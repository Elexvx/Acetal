"""仅使用新建 QA 数据库验证部署角色及原始初始化 SQL，不接触现有业务库。
Validate deployment roles and original initialization SQL in a new QA database only.
"""
import os
from pathlib import Path
import secrets
import subprocess
import uuid

ROOT = Path(__file__).resolve().parents[1]
SUFFIX = uuid.uuid4().hex
DATABASE = "acetal_deploy_qa_" + SUFFIX
ROLE = "acetal_app_qa_" + SUFFIX
MIGRATION_ROLE = "acetal_mig_qa_" + SUFFIX
ADMIN = os.environ.copy()
APP = {**ADMIN, "PGUSER": ROLE, "PGPASSWORD": secrets.token_urlsafe(32)}
MIGRATION = {**ADMIN, "PGUSER": MIGRATION_ROLE, "PGPASSWORD": secrets.token_urlsafe(32)}


def psql(sql, env=ADMIN, database="postgres", file=None):
    command = ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At", "-d", database]
    command += ["-f", "-"] if file else ["-c", sql]
    return subprocess.run(command, env=env, check=True, text=True, capture_output=True, input=file.read_text() if file else None).stdout.strip()


psql('CREATE DATABASE "' + DATABASE + '"')
try:
    env = {**ADMIN, "POSTGRES_USER": ADMIN["PGUSER"], "POSTGRES_DB": DATABASE,
           "ACETAL_DB_APP_USER": ROLE, "ACETAL_DB_PASSWORD": APP["PGPASSWORD"],
           "ACETAL_DB_MIGRATION_USER": MIGRATION_ROLE, "ACETAL_DB_MIGRATION_PASSWORD": MIGRATION["PGPASSWORD"]}
    subprocess.run(["bash", str(ROOT / "deploy/database/10-application-role.sh")],
                   env=env, check=True, capture_output=True, text=True)
    flags = psql("SELECT rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=current_user", APP, DATABASE)
    assert flags == "f|f|f|f|f", flags
    psql(None, MIGRATION, DATABASE, ROOT / "backend/src/main/resources/db/migration/main.sql")
    migrations = sorted((ROOT / "plugins").glob("*/migrations/*__plugin_initialization.sql"))
    assert len(migrations) == 0, "Core modules must not ship optional plugin initialization SQL files"
    for sql in ("CREATE ROLE forbidden_qa", "CREATE DATABASE forbidden_qa",
                'ALTER ROLE "' + ROLE + '" SUPERUSER', "SELECT * FROM pg_authid", "CREATE TABLE public.forbidden_qa(id int)",
                "SET ROLE " + MIGRATION_ROLE, "TRUNCATE TABLE public.platform_user"):
        try:
            psql(sql, APP, DATABASE)
        except subprocess.CalledProcessError as failure:
            assert "permission denied" in failure.stderr.lower() or "must be superuser" in failure.stderr.lower(), failure.stderr
        else:
            raise AssertionError("Restricted operation unexpectedly succeeded")
    psql("CREATE TABLE public.qa_grants(id bigserial PRIMARY KEY, value text)", MIGRATION, DATABASE)
    psql("INSERT INTO public.qa_grants(value) VALUES ('before'); UPDATE public.qa_grants SET value='after'", APP, DATABASE)
    assert psql("SELECT value FROM public.qa_grants", APP, DATABASE) == "after"
    psql("DELETE FROM public.qa_grants", APP, DATABASE)
    psql("ALTER TABLE public.qa_grants ADD COLUMN extra text; DROP TABLE public.qa_grants", MIGRATION, DATABASE)
    psql("CREATE TEMP TABLE qa_temp(id int); INSERT INTO qa_temp VALUES (1)", APP, DATABASE)
    print(f"PASS: new-volume initializer, five restricted role flags, B52, {len(migrations)} plugin initializations, seven restricted operations, runtime CRUD/default sequence grants, migrator DDL, temporary tables")
finally:
    psql('DROP DATABASE "' + DATABASE + '" WITH (FORCE)')
    psql('DROP ROLE IF EXISTS "' + ROLE + '"')
    psql('DROP ROLE IF EXISTS "' + MIGRATION_ROLE + '"')
