FROM debian:buster-slim@sha256:bb3dc79fddbca7e8903248ab916bb775c96ec61014b3d02b4f06043b604726dc

ARG TARGETARCH
ARG PYPY_VERSION=7.3.9
ARG PYPY_SHA256_ARM64=dfc62f2c453fb851d10a1879c6e75c31ffebbf2a44d181bb06fcac4750d023fc
ARG PYPY_SHA256_AMD64=c58195124d807ecc527499ee19bc511ed753f4f2e418203ca51bc7e3b124d5d1

RUN sed -i 's|deb.debian.org/debian-security|archive.debian.org/debian-security|; s|deb.debian.org/debian|archive.debian.org/debian|' /etc/apt/sources.list \
    && sed -i '/buster-updates/d' /etc/apt/sources.list \
    && apt-get -o Acquire::Check-Valid-Until=false update \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates curl bzip2 \
    && case "$TARGETARCH" in \
         arm64) archive="pypy3.7-v${PYPY_VERSION}-aarch64.tar.bz2"; checksum="$PYPY_SHA256_ARM64"; multiarch="aarch64-linux-gnu" ;; \
         amd64) archive="pypy3.7-v${PYPY_VERSION}-linux64.tar.bz2"; checksum="$PYPY_SHA256_AMD64"; multiarch="x86_64-linux-gnu" ;; \
         *) echo "unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
       esac \
    && curl -fsSLo /tmp/pypy.tar.bz2 "https://downloads.python.org/pypy/${archive}" \
    && echo "${checksum}  /tmp/pypy.tar.bz2" | sha256sum -c - \
    && mkdir /opt/pypy \
    && tar -xjf /tmp/pypy.tar.bz2 --strip-components=1 -C /opt/pypy \
    && rm -f /tmp/pypy.tar.bz2 \
    && apt-get purge -y --auto-remove curl bzip2 \
    && apt-get install -y --no-install-recommends libbz2-1.0 libexpat1 libffi6 libncursesw6 libsqlite3-0 libssl1.1 zlib1g \
    && ln -s "/lib/${multiarch}/libtinfo.so.6" "/usr/lib/${multiarch}/libtinfow.so.6" \
    && chmod -R a+rX /opt/pypy \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 65532 --no-create-home --shell /usr/sbin/nologin judge \
    && mkdir /source \
    && chown 65532:65532 /source

USER 65532:65532
ENTRYPOINT ["/opt/pypy/bin/pypy3", "-I", "-B"]
