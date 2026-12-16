# Stage 1: Build Spring Boot jar with JDK 21
FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /workspace

COPY gradlew settings.gradle.kts build.gradle.kts ./
COPY gradle ./gradle
RUN chmod +x gradlew

# Pre-fetch dependencies for caching
RUN ./gradlew --no-daemon dependencies --configuration runtimeClasspath > /dev/null

COPY src ./src
RUN ./gradlew --no-daemon bootJar

# Stage 2: Minimal non-root JRE 21 runtime
FROM eclipse-temurin:21-jre-alpine AS runtime
WORKDIR /app

RUN addgroup -S envsync && adduser -S -G envsync -u 10001 envsync

COPY --from=build --chown=envsync:envsync /workspace/build/libs/*.jar /app/app.jar

USER envsync:envsync
EXPOSE 8080

HEALTHCHECK --interval=10s --timeout=3s --start-period=25s --retries=5 \
    CMD wget -qO- http://127.0.0.1:8080/actuator/health/readiness > /dev/null || exit 1

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
