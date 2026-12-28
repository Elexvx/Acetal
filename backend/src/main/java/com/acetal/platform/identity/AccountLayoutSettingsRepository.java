package com.acetal.platform.identity;

import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class AccountLayoutSettingsRepository {
    public record Stored(String rawJson) {}

    private final JdbcClient jdbc;

    public AccountLayoutSettingsRepository(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    public Optional<Stored> find(String actor) {
        return jdbc.sql(
                        "SELECT layout_settings::text AS layout_settings FROM platform_user WHERE username=:actor AND enabled AND deleted_at IS NULL")
                .param("actor", actor)
                .query((rs, row) -> new Stored(rs.getString("layout_settings")))
                .optional();
    }

    public boolean save(String actor, String rawJson) {
        // A UI preference does not invalidate concurrent profile/permission edits.
        return jdbc.sql(
                                "UPDATE platform_user SET layout_settings=CAST(:settings AS jsonb) WHERE username=:actor AND enabled AND deleted_at IS NULL")
                        .param("settings", rawJson)
                        .param("actor", actor)
                        .update()
                == 1;
    }
}
