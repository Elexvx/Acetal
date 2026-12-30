# 固定官方 gosu 源码并保留模块校验；仅更新已修补的 Go 编译器。
# Pin upstream gosu source and module verification; update only the patched Go compiler.
FROM golang:1.26.9-alpine3.23 AS gosu-build
RUN apk add --no-cache git
WORKDIR /src/gosu
RUN git init . \
    && git remote add origin https://github.com/tianon/gosu.git \
    && git fetch --depth 1 origin 6456aaa0f3c854d199d0f037f068eb97515b7513 \
    && git checkout --detach FETCH_HEAD \
    && test "$(git rev-parse HEAD)" = 6456aaa0f3c854d199d0f037f068eb97515b7513 \
    && go mod download \
    && go mod verify \
    && CGO_ENABLED=0 go build -mod=readonly -trimpath -buildvcs=true -ldflags '-d -w' -o /out/gosu . \
    && go version -m /out/gosu | grep -F go1.26.9 \
    && /out/gosu --version | grep -F '1.19'

# 保留 PostgreSQL 18.6 的入口、信号、目录及降权流程；不修改数据库版本或现有卷。
# Preserve PostgreSQL 18.6 entrypoint, signals, directories and privilege drop; do not change data volumes.
FROM postgres:18.6@sha256:74935e72241653ca55e0414067e6d8763aceb8a810eb51b452253ec3dcfc4336
COPY --from=gosu-build --chown=0:0 --chmod=0755 /out/gosu /usr/local/bin/gosu
# 保持 PostgreSQL 18.6 版本不变，应用 Debian 13 已发布的系统安全补丁；删除默认测试证书。
# Keep PostgreSQL 18.6 pinned while applying published Debian 13 OS security updates; remove bundled test certs.
RUN apt-mark hold 'postgresql-*' 'libpq*' \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* \
    && rm -f /etc/ssl/private/ssl-cert-snakeoil.key /etc/ssl/certs/ssl-cert-snakeoil.pem \
    && test "$(gosu postgres id -u)" = 999 \
    && test "$(gosu postgres id -g)" = 999 \
    && test "$(stat -c '%a' /usr/local/bin/gosu)" = 755
