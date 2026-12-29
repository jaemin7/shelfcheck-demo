const test = require('node:test')
const assert = require('node:assert/strict')
const { readBarcode } = require('../src/reader.js')

// 독립적인 Code 39 비트 마스크로 테스트용 RGBA 픽셀을 그립니다.
function label(text, scale = 4, margin = 22) {
  const masks = [0x034, 0x121, 0x061, 0x160, 0x031, 0x130,
    0x070, 0x025, 0x124, 0x064, 0x019, 0x094]
  const width = Math.round((116 + margin * 2) * scale)
  const height = 128
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  let x = margin
  for (const symbol of text) {
    const mask = masks['0123456789D*'.indexOf(symbol)]
    for (let i = 0; i < 9; i++) {
      const end = x + ((mask & (256 >> i)) ? 2 : 1)
      if (i % 2 === 0) {
        for (let y = 8; y < 120; y++) {
          for (let p = Math.round(x * scale); p < Math.round(end * scale); p++) {
            data.fill(24, (y * width + p) * 4, (y * width + p) * 4 + 3)
          }
        }
      }
      x = end
    }
    x++
  }
  return { width, height, data }
}

test('가상 목록과 무관한 번호와 앞자리 0까지 픽셀에서 복원한다', () => {
  for (const code of ['D000000', 'D012345', 'D678910', 'D999999', 'D565656', 'D240565']) {
    assert.equal(readBarcode(label('*' + code + '*')), code)
  }
})

test('라벨의 가로 배율과 양쪽 여백이 달라도 판독한다', () => {
  for (const [scale, margin] of [[1, 8], [2, 7], [2.5, 6], [4, 22], [6, 12]]) {
    assert.equal(readBarcode(label('*D135790*', scale, margin)), 'D135790')
  }
})

test('시작·끝 기호, 접두사, 숫자 자릿수와 여백을 검사한다', () => {
  for (const text of ['0D123456*', '*D1234560', '*0123456*', '*D12D456*', '*D12345*', '*D1234567*']) {
    assert.equal(readBarcode(label(text)), '')
  }
  assert.equal(readBarcode(label('*D123456*', 4, 0)), '')
})

test('손상된 입력과 빈 화면을 거부한다', () => {
  const image = label('*D246802*')
  image.data.fill(255)
  for (const invalid of [undefined, null, {}, image, { ...image, data: image.data.slice(4) }]) {
    assert.equal(readBarcode(invalid), '')
  }
})

test('흰 띠가 일부를 가려도 과반의 판독값이 남으면 확정한다', () => {
  const image = label('*D123456*')
  image.data.fill(255, 0, image.width * 4 * 48)
  assert.equal(readBarcode(image), 'D123456')
  image.data.fill(255, 0, image.width * 4 * 75)
  assert.equal(readBarcode(image), '')
})

test('다른 유효한 번호가 한 줄만 섞여도 다수결로 덮어쓰지 않는다', () => {
  const image = label('*D555555*')
  const other = label('*D555556*')
  image.data.set(other.data.subarray(0, image.width * 4 * 32))
  assert.equal(readBarcode(image), '')
})
