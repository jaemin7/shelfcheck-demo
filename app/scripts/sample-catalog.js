import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'

// Only fictional examples. Preserve the scanner's four supported prefixes.
const books = {
  W910001: ['구름이 머무는 숲', '가상 작가 A', 'DEMO-01', '블라인딩', 2],
  E920002: ['여름의 궤도', '가상 작가 B', '', '폐기', 3],
  M930003: ['파도의 지도', '가상 작가 C', '', '소재불명', 4],
  N940004: ['꽃의 시간', '가상 작가 D', '', '소장', 5],
  W950005: ['달빛 산책', '가상 작가 E', 'DEMO-05', '폐기', 6],
}
const data = JSON.stringify({ count: Object.keys(books).length, books })
const output = new URL('../public/catalog.json.gz', import.meta.url)
mkdirSync(new URL('.', output), { recursive: true })
if (!existsSync(output)) {
  writeFileSync(output, gzipSync(data), { flag: 'wx' })
} else if (gunzipSync(readFileSync(output)).toString() !== data) {
  throw new Error('다른 도서 목록이 있습니다. 이 예제는 가상 도서 5권만 사용합니다. 기존 파일은 별도로 보관하세요.')
}
