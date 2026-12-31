# 서가체크 · 모바일 앱 소스

**안드 v2.5 · 아이폰 v4.1**의 카메라 판독, 도서 분류, 중복 방지, 선반 집계와 선반 등록을 가상 도서 5권으로 실행할 수 있습니다. 실제 도서 목록, 업무 시트 주소, 사용자 기록, 서명 키와 운영용 배포 파일은 포함하지 않습니다.

[브라우저 체험판](https://jaemin7.github.io/shelfcheck-demo/?v=60dcc3a)은 안드 v2.5 화면과 가상 라벨, 모의 시트로 두 작업을 보여 줍니다. 이 폴더의 앱은 기기 카메라를 사용하며 직접 입력도 지원합니다. [버전별 업데이트 내역](../CHANGELOG.md)에서 기종별 변경 사항을 볼 수 있습니다.

## 실행

Node.js 22.12 이상과 npm을 준비하고 저장소 루트에서 실행합니다.

```sh
cd app
npm ci
npm test
npm run dev
```

터미널에 표시된 로컬 주소에서 등록번호를 직접 입력하고 **조회**를 누릅니다. 카메라는 localhost 또는 HTTPS 환경에서 권한을 허용한 뒤 사용할 수 있습니다. [목록 생성기](scripts/sample-catalog.js)가 테스트와 실행, 빌드 전에 가상 데이터를 준비합니다. 같은 위치에 다른 파일이 있으면 덮어쓰지 않고 중단합니다.

| 예시 등록번호 | 가상 도서 | 예상 판정 |
| --- | --- | --- |
| W910001 | 구름이 머무는 숲 | 그대로 둘 도서 |
| E920002 | 여름의 궤도 | 폐기도서 |
| M930003 | 파도의 지도 | 소재불명 도서 |
| N940004 | 꽃의 시간 | 보존번호 없는 도서 |
| W950005 | 달빛 산책 | 폐기도서 |

같은 선반에서 위 번호를 모두 입력하면 총 5권, 폐기 2권, 북트럭 2권입니다. 같은 번호를 한 번 더 입력해도 권수는 늘지 않습니다. 도서 스캔에서는 가상 목록에 없는 유효한 번호를 폐기로 분류하므로 실제 업무에 사용하지 마세요.

## 선반 등록 확인하기

오른쪽 위 **메뉴 → 선반 등록**에서 `w910001`, `e920002`, `W910001`을 차례로 추가해 보세요. 목록에는 최근에 넣은 번호가 먼저 보이고, 대소문자만 다른 중복 번호는 한 번만 담습니다. 선반 등록은 분류 결과와 관계없이 확정된 번호를 담습니다.

**시트용 복사**에서 날짜를 확인하고 가상 이름을 입력합니다. **날짜와 이름 포함 복사**를 선택하면 날짜, 이름, `W910001`, `E920002`가 순서대로 한 열에 들어갑니다. 빈 선반 열의 2행 셀을 한 번만 선택하고 붙여넣으세요. **등록번호만 복사**를 쓸 때는 4행에서 시작합니다. 도서 스캔과 선반 등록 기록은 브라우저에 따로 저장됩니다.

## 코드 살펴보기

| 기능 | 시작할 파일 |
| --- | --- |
| 안드로이드 카메라와 ML Kit 인식 | [NativeScanner.java](android/NativeScanner.java), [MainActivity.java](android/MainActivity.java) |
| 웹 카메라, 장면 선택과 인식 주기 | [Scanner.jsx](src/Scanner.jsx), [frameChoice.js](src/frameChoice.js), [scanTiming.js](src/scanTiming.js) |
| 바코드와 인쇄 번호 교차 확인 | [decoder.worker.js](src/decoder.worker.js), [ocr.js](src/ocr.js), [digitShape.js](src/digitShape.js) |
| 연속 판독, 분류, 중복 방지와 집계 | [domain.js](src/domain.js), [테스트](tests/domain.test.js) |
| 작업 메뉴와 등록 목록 | [SideMenu.jsx](src/SideMenu.jsx), [Registration.jsx](src/Registration.jsx), [register.js](src/register.js) |
| 세로 복사와 등록 시트 연결 | [registrationColumn.js](src/registrationColumn.js), [registerSheet.js](src/registerSheet.js), [WebKit 테스트](tests/ios-sheet.mjs) |
| 시트 복사와 플랫폼별 서식 | [work.js](src/work.js), [테스트](tests/work.test.js) |
| 엑셀 변환, 목록 검증과 오프라인 저장 | [catalog.py](scripts/catalog.py), [catalog.js](src/catalog.js), [서비스 워커](scripts/worker-template.js) |

## 빌드

- 웹앱은 `npm run build`로 `dist/`를 만들고 `npm run preview`로 확인합니다. 처음 열어 **오프라인 준비 완료**가 표시되면 연결을 끊고 새로고침해 볼 수 있습니다.
- 안드로이드는 웹 빌드 후 JDK 17, Android SDK 36과 Android Gradle Plugin 9.1 호환 Gradle 환경에서 `gradle -p android assembleDebug`를 실행합니다. 예제의 앱 ID는 `kr.shelfcheck.example`입니다.
- 아이폰용 [공유 빌드](scripts/build-share.mjs)는 웹 빌드 후 `node scripts/build-share.mjs https://example.invalid/`로 시험할 수 있습니다. 예시 주소는 실제 배포 시 자신의 HTTPS 원점으로 바꾸세요. 웹 파일은 `.test-data/share/dist/`, 초대 링크는 `release/`에 따로 생성됩니다. 빌드만으로 배포되지는 않습니다.

### 연습용 시트 바로가기 설정

두 시트는 기본적으로 설정되어 있지 않습니다. 필요한 바로가기만 빌드 전에 환경 변수로 지정합니다. 안드로이드는 위의 Gradle 명령을, 아이폰은 공유 빌드 명령을 다시 실행합니다.

| 환경 변수 | 용도 |
| --- | --- |
| `SHELFCHECK_DEMO_SHEET_ID` | 도서 스캔 집계용 연습 시트의 문서 ID |
| `SHELFCHECK_DEMO_REGISTER_SHEET_ID` | 선반 등록용 연습 시트의 문서 ID |
| `SHELFCHECK_DEMO_REGISTER_GID` | 등록 시트에서 열 탭의 숫자 ID. 선택 사항 |

문서 ID만 입력하고 전체 URL은 넣지 마세요. 등록 시트를 설정하지 않으면 등록 시트 바로가기는 표시되지 않습니다. 두 작업의 복사는 시트 설정 없이도 가능하며, 앱은 복사한 내용을 자동 전송하지 않습니다.

빌드 결과, 개인 설정, 변환한 데이터와 공유 링크는 [.gitignore](.gitignore)에서 제외합니다.
