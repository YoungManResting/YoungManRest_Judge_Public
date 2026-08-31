# Rested Judge Runner

인증된 Spring 백엔드 요청을 받아 사용자 Java/Python 코드를 네트워크 없는 일회성 Docker 컨테이너에서 실행하는 작은 Node 24 HTTP 서비스입니다. 외부 npm 패키지를 사용하지 않습니다.

## 로컬 실행

Docker Desktop과 Node.js 24가 필요합니다.

```bash
cp .env.example .env
# .env의 JUDGE_TOKEN을 임의의 긴 값으로 변경
./scripts/build-images.sh
./scripts/run-local.sh
```

다른 터미널에서 다음을 실행합니다.

```bash
export JUDGE_TOKEN='위에서 설정한 값'
./scripts/smoke-test.sh
```

API는 `POST /execute`이며 `Authorization: Bearer <JUDGE_TOKEN>`과 아래 JSON을 받습니다.

```json
{"language":"PYTHON","sourceCode":"print(input())","standardInput":"hello\n"}
```

Java의 `public class` 이름은 안전한 정규식으로 찾아 같은 이름의 `.java` 파일로 실행합니다. `public class`가 없으면 `Main`을 사용합니다.

## OCI 운영

운영에서는 Docker에 gVisor의 `runsc` 런타임을 먼저 등록하고 `JUDGE_RUNTIME=runsc`를 사용합니다. `deploy/rested-judge-runner.service`는 서비스 예시입니다. 서비스는 루프백에만 바인딩되므로 기존 백엔드에서 접근시키려면 mTLS 리버스 프록시 또는 사설 터널을 둡니다. 공인 인터넷에 포트를 직접 열지 않습니다.

`JUDGE_TOKEN`은 `/etc/rested/judge-runner.env` 같은 권한 제한 파일에 저장하고 소스 저장소나 프로젝트 `.env`에 커밋하지 않습니다. 런타임 이미지는 PyPy 다운로드 SHA-256, Debian과 Temurin 멀티아키텍처 digest를 고정합니다. Java 보안 패치 버전을 올릴 때 Temurin 태그와 digest를 함께 갱신하고 이미지를 다시 빌드해야 합니다.

컨테이너는 네트워크 없음, 읽기 전용 루트, capability 전체 제거, no-new-privileges, 비루트 사용자, CPU 1개, 메모리 512 MiB, PID 64개, 제한된 tmpfs로 실행됩니다. 게이트웨이는 Node가 보고하는 가용 CPU 수와 남은 메모리에서 호스트용 1 GiB 및 실행당 768 MiB를 예약해 동시 실행 수를 매 요청 계산합니다. `JUDGE_MAX_CONCURRENT_EXECUTIONS`에 양수를 설정하면 이 자동 상한을 더 낮출 수 있습니다. 여유 슬롯이 없으면 요청을 쌓지 않고 429를 반환합니다. 사용자 응답에는 Docker 오류, 컨테이너 ID, 호스트 경로를 노출하지 않습니다.
