# NANDA Index 등록 준비 & 공식 적합성 검사

이 폴더는 두 사이트(**A — HanDok Craft & Care**, **B — EuroDuty & Ship Agent**)를
[Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) 제출 뒤
[NANDA Index](https://nandaindex.org/)에 등록하기 위한 선행 작업과 배포용 스크립트를 담는다.
**실제 등록(POST /api/v1/orgs, 도메인 TXT 인증, 공개 목록 PR)은 배포한 소유자가 한다.**

## 1. 지금까지 확인·보완한 것 (2026-12-17)

| 항목 | 결과 |
| --- | --- |
| `site-a/agent-manifest.json`, `site-b/agent-manifest.json` | 스펙 §3.3 필수 항목(`networks[].name/front_man/hocon`, `llm_router`, `peer_policy`+`allowed_peers`, `deployment.mode: static`, `actions`) 충족. NANDA 등록 메타데이터의 원천이 되도록 `version`, `description`, `tags`, `publisher`, `license`, `nanda`(등록 파일 경로) 블록을 보탰다. |
| `site-a/handok_craft.network.json`, `site-b/euroduty_ship.network.json` | 빌드 산출물(직접 편집 금지). `metadata.description`·`sample_queries`와 `front_man` 에이전트 존재 여부를 `prepare_nanda.mjs --check`로 검증한다. 현재 문제 없음. |
| `site-a/_headers`, `site-b/_headers` | `.well-known/agent-card.json`, `.well-known/agentfacts.json` 에 `Access-Control-Allow-Origin: *` 규칙을 추가(배포 후 파일이 생기면 브라우저 도구에서도 읽힌다). |
| `build_network.mjs --check` | 두 사이트 모두 경고 0건 통과(manifest 수정 뒤 재실행 확인). |
| NANDA SMB(소규모 사업자) 경로 요건 | 호스팅할 **A2A Agent Card**(`registry_url`, `media_type: application/a2a-agent-card+json`)와 **AgentFacts**(agentfacts.org schema v1), 소유 도메인 증명(TXT), 이메일 확인이 필요하다. 아래 템플릿과 스크립트가 이 형식을 그대로 만든다. |

## 2. 파일 구성

```text
nanda/
  prepare_nanda.mjs            검사(--check) / 배포용 파일 생성(--origin-a … --origin-b … --email …)
  templates/
    site-a.agent-card.json     A2A Agent Card 템플릿 (NANDA 카드 검증 통과)
    site-a.agentfacts.json     AgentFacts v1 메타데이터 템플릿
    site-a.register.json       POST /api/v1/orgs 페이로드 템플릿
    site-b.agent-card.json
    site-b.agentfacts.json
    site-b.register.json
  tests/nanda.test.mjs         템플릿·검증기·생성기 단위 테스트
  out/                         (배포 실행 시 생성, .gitignore) 이메일이 든 등록 페이로드
```

템플릿의 자리표시자는 `{{SITE_A_ORIGIN}}`, `{{SITE_B_ORIGIN}}`, `{{SITE_A_DOMAIN}}`,
`{{SITE_B_DOMAIN}}`, `{{CONTACT_EMAIL}}` 다섯 가지다. 저장소에는 자리표시자만 있고,
실제 이메일·주소는 배포 명령을 실행할 때만 로컬 `nanda/out/`에 쓰이며 커밋되지 않는다.

## 3. 배포 전 확인 (지금 바로 실행 가능)

```shell
# 저장소 루트에서 (build_network.mjs는 공식 agentic-web 저장소를 ../upstream에 받아 둔 경로)
node nanda/prepare_nanda.mjs --check
node ../upstream/skills/agentify-website/scripts/build_network.mjs site-a/handok_craft.hocon --manifest site-a/agent-manifest.json --check
node ../upstream/skills/agentify-website/scripts/build_network.mjs site-b/euroduty_ship.hocon --manifest site-b/agent-manifest.json --check
node --test "nanda/tests/*.test.mjs"
```

`--check`는 실제 배포 없이도 두 manifest·network 파일·여섯 템플릿이
Worldwide Agentic Web MVP 0.3 필드와 NANDA Index의 카드·등록 스키마 요건을
충족하는지 검사한다. 실패가 있으면 문제 목록과 함께 0이 아닌 코드로 끝난다.

## 4. 배포 후 NANDA 파일 만들기

사이트 A와 B는 **서로 다른 호스트(origin)** 에 HTTPS로 배포되어야 한다(같은 origin이면
런타임이 동의 카드를 건너뛴다). 먼저 `site-a/`의 파트너 URL을 배포 주소로 맞추고 `handok_craft.network.json`을 재빌드하라.

```shell
# 예: A는 GitHub Pages, B는 Netlify (두 호스트가 반드시 달라야 한다)
node nanda/prepare_nanda.mjs \
  --origin-a https://<A의 배포 주소(하위 경로 포함 가능)> \
  --origin-b https://<B의 배포 주소> \
  --email <NANDA 연락 이메일>
```

이 명령은 다음 여섯 파일을 만든다.

- `site-a/.well-known/agent-card.json` — A2A Agent Card (`https://<A>/.well-known/agent-card.json`)
- `site-a/.well-known/agentfacts.json` — AgentFacts v1 (`https://<A>/.well-known/agentfacts.json`)
- `site-b/.well-known/agent-card.json`
- `site-b/.well-known/agentfacts.json`
- `nanda/out/registration.site-a.json` — `POST /api/v1/orgs` 본문
- `nanda/out/registration.site-b.json`

그다음 두 `.well-known` 파일을 커밋·재배포하고, 주소가 200으로 열리는지 확인한다.

```shell
curl -sS https://<A>/.well-known/agent-card.json | head -20
curl -sS https://<B>/.well-known/agent-card.json | head -20
```

> `--origin-a`는 `https://<host>` 또는 `https://<host>/<repo>` 꼴이어도 된다.
> `domain`은 URL의 호스트 이름으로 채워진다. 두 사이트가 같은 호스트면 스크립트가 거부한다.
> 이메일은 NANDA 등록 시 공개 검색 결과(owner record)에 나타날 수 있으니, 공개되어도
> 괜찮은 주소나 전용 주소를 쓴다. (공개 저장소 파일에는 실제 이메일을 커밋하지 않는다.)

## 5. NANDA Index 실제 등록 절차 (배포 후, 사용자 확인 후)

[NANDA Index Developers](https://nandaindex.org/developers) 기준. 웹 대시보드
<https://nandaindex.org/dashboard/orgs/new>에서 해도 되고, 아래처럼 API로 해도 된다.
`org_id`는 영구 불변이다(`handok-craft-care`, `euroduty-ship-agent` 로 템플릿에 넣어 두었다).

```shell
# 1) 계정 만들기 → 이메일 인증 링크 확인
curl -X POST "https://api.nandaindex.org/auth/register" \
  -H "Content-Type: application/json" \
  -d '{"email":"<CONTACT_EMAIL>","password":"<8자 이상 비밀번호>"}'
# 받은 메일의 토큰으로:
curl -X POST "https://api.nandaindex.org/auth/verify-account" \
  -H "Content-Type: application/json" -d '{"token":"<메일 토큰>"}'

# 2) 로그인 (토큰은 하루 유효)
curl -X POST "https://api.nandaindex.org/auth/login" \
  -H "Content-Type: application/json" \
  -d '{"email":"<CONTACT_EMAIL>","password":"<비밀번호>"}'
export TOKEN="eyJ..."

# 3) 두 사이트 등록 (entry는 pending 상태로 시작)
curl -X POST "https://api.nandaindex.org/api/v1/orgs" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data-binary @nanda/out/registration.site-a.json
curl -X POST "https://api.nandaindex.org/api/v1/orgs" \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  --data-binary @nanda/out/registration.site-b.json

# 4) 도메인 소유 증명: 챌린지를 받아 DNS TXT 로 게시 → 검증
curl -X POST "https://api.nandaindex.org/api/v1/orgs/handok-craft-care/domain-challenge" \
  -H "Authorization: Bearer $TOKEN"
# 응답 예: record_name "_nanda-challenge.<domain>", record_value "nanda-verify=<token>"
# DNS 관리 화면에서 위 TXT 레코드를 게시한 뒤:
curl -X POST "https://api.nandaindex.org/api/v1/orgs/handok-craft-care/verify-domain" \
  -H "Authorization: Bearer $TOKEN"
# euroduty-ship-agent 도 같은 순서로 반복

# 5) 확인
curl "https://api.nandaindex.org/api/v1/index/handok-craft-care"
curl "https://api.nandaindex.org/api/v1/index/euroduty-ship-agent"
```

### 꼭 알아 둘 제약 — 도메인 증명

- NANDA SMB 경로는 **소유 도메인의 DNS TXT 레코드**를 요구한다. `*.github.io`는
  GitHub 소유 도메인이라 TXT 레코드를 추가할 수 없다. GitHub Pages만 쓸 거면
  **직접 소유한 도메인**(예: 연 1만 원대 도메인)을 사서 GitHub Pages에 연결(CNAME,
  `custom domain`)한 뒤 그 도메인으로 `--origin-a`를 실행하는 것이 가장 깔끔하다.
- 도메인 없이 등록할 수 있는 것은 NANDA의 `personal` 경로뿐인데, 개인 계정 신원이
  해석 레코드에 검증 가능하게 묶여야 하는 별도 대상이고 사이트용이 아니다.
- 도메인이 아직 없다면: `.well-known/agent-card.json`과 `agentfacts.json`은
  A2A/AgentFacts 표준 발견 파일로 그대로 유효하니 먼저 배포해 두고, 도메인 준비 후
  `prepare_nanda.mjs`를 새 도메인으로 다시 실행해 등록하면 된다. 등록 뒤에는
  `PUT /api/v1/orgs/{org_id}`로 `registry_url`·`description`·`version` 등을 고칠 수 있다.
- 도메인 증명이 끝나야만 엔트리가 `active`가 되고 공개 인덱스·검색에 보인다.
- `contact_email`의 이메일 확인도 함께 해 두는 것이 권장된다.

### (선택) 공식 사이트 목록 PR

NANDA 등록과 별개로 [cognizant-ai-labs/agentic-web의 docs/agentic_websites.md](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md)에
사이트 행을 추가하는 PR이 있다. **공개 게시이므로** 저장소 소유자가 내용을 확인한 뒤 올린다.

## 6. 템플릿이 담는 메타데이터

- **Agent Card**: `name`, `description`, `version`, `provider`, `supportedInterfaces`
  (`HTTP+JSON` / `0.3`, 네트워크 URL `…/handok_craft` · `…/euroduty_ship`),
  `capabilities`, `defaultInputModes/OutputModes`, `skills`(네트워크 이름·도구 설명·예시 질문),
  `extensions` 아래 Open Agentic Web 0.3 매니페스트·네트워크·파트너 URL.
- **AgentFacts**: `id`, `agent_name`(`urn:agent:<domain>:<network>`), `label`, `description`,
  `version`, `provider`, `endpoints.static`, `capabilities`(modalities/authentication), `skills`,
  `tags`, `openAgenticWeb`(매니페스트·네트워크·frontMan·액션 목록·브리지 액션·파트너·라이선스).
- **등록 페이로드**: `org_id`, `display_name`, `hosting_path: "smb"`, `domain`,
  `contact_email`, `registry_url`(Agent Card), `media_type: "application/a2a-agent-card+json"`,
  `ttl_seconds`, `version`, `description`, `tags`, `publisher`, `extensions`, `entry_data`.
