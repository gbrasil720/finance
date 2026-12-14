FROM debian:bookworm-slim
RUN dpkg --add-architecture i386 && apt-get update && apt-get install -y --no-install-recommends libc6:i386 libstdc++6:i386 libgcc-s1:i386 libncurses5:i386 zlib1g:i386 libcrypt1:i386 xvfb xauth libxrender1 libxtst6 libxi6 fontconfig fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
RUN useradd -m pva
USER pva
