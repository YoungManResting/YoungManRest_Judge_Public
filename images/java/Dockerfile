FROM eclipse-temurin:8u492-b09-jdk-jammy@sha256:b5f541356025b22031e2337b72c2d2a511bacf7eb79100acb7f107a06cacc838

COPY JudgeLauncher.java /opt/judge/JudgeLauncher.java
RUN javac -source 8 -target 8 -d /opt/judge /opt/judge/JudgeLauncher.java \
    && rm /opt/judge/JudgeLauncher.java \
    && mkdir /source /work \
    && chown -R 65532:65532 /opt/judge /source /work

USER 65532:65532
ENTRYPOINT ["java", "-Xms8m", "-Xmx32m", "-cp", "/opt/judge", "JudgeLauncher"]
