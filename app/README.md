# 서가체크 · 모바일 앱 소스

안드로이드 v2.4와 아이폰 웹앱 v4에서 사용한 카메라 판독, 도서 분류, 중복 방지, 선반 집계 코드를 가상 도서 5권으로 실행할 수 있습니다. 실제 도서 목록, 업무 시트 주소, 사용자 기록, 서명 키와 배포 파일은 포함하지 않습니다.

브라우저에서 바로 확인하려면 [가상 카메라 체험판](https://jaemin7.github.io/shelfcheck-demo/?v=250ab6b)을 열어 보세요. 체험판은 안드 v2.3 화면에서 가상 라벨을 보여 줍니다. 이 폴더의 앱은 기기 카메라를 직접 사용하며 카메라 없이도 등록번호로 조회할 수 있습니다.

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

같은 선반에서 위 번호를 모두 입력하면 총 5권, 폐기 2권, 북트럭 2권입니다. 같은 번호를 한 번 더 입력해도 권수는 늘지 않습니다. 목록에 없는 유효한 번호는 폐기로 분류하므로 실제 업무에 사용하지 마세요.

## 코드 살펴보기

| 기능 | 시작할 파일 |
| --- | --- |
| 안드로이드 카메라와 ML Kit 인식 | [NativeScanner.java](android/NativeScanner.java), [MainActivity.java](android/MainActivity.java) |
| 웹 카메라, 장면 선택과 인식 주기 | [Scanner.jsx](src/Scanner.jsx), [frameChoice.js](src/frameChoice.js), [scanTiming.js](src/scanTiming.js) |
| 바코드와 인쇄 번호 교차 확인 | [decoder.worker.js](src/decoder.worker.js), [ocr.js](src/ocr.js), [digitShape.js](src/digitShape.js) |
| 연속 판독, 분류, 중복 방지와 집계 | [domain.js](src/domain.js), [테스트](tests/domain.test.js) |
| 시트 복사와 플랫폼별 서식 | [work.js](src/work.js), [테스트](tests/work.test.js) |
| 엑셀 변환, 목록 검증과 오프라인 저장 | [catalog.py](scripts/catalog.py), [catalog.js](src/catalog.js), [서비스 워커](scripts/worker-template.js) |

## 빌드

- 웹앱은 `npm run build`로 `dist/`를 만들고 `npm run preview`로 확인합니다. 처음 열어 **오프라인 준비 완료**가 표시되면 연결을 끊고 새로고침해 볼 수 있습니다.
- 안드로이드는 웹 빌드 후 JDK 17, Android SDK 36과 Android Gradle Plugin 9.1 호환 Gradle 환경에서 `gradle -p android assembleDebug`를 실행합니다. 예제의 앱 ID는 `kr.shelfcheck.example`입니다.
- [별도 공유 빌드](scripts/build-share.mjs)와 안드로이드 빌드의 시트 설정은 기본적으로 비어 있습니다. 테스트에 필요한 경우 별도 연습용 시트 ID만 `SHELFCHECK_DEMO_SHEET_ID` 환경 변수로 지정할 수 있습니다. 앱은 시트 링크만 열며 내용을 전송하지 않습니다.

빌드 결과, 개인 설정, 변환한 데이터와 공유 링크는 [.gitignore](.gitignore)에서 제외합니다.
