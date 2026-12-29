(() => {
  'use strict'

  // Code 39 기호별 막대와 공백의 폭. 이 예제는 좁은 폭 1, 넓은 폭 2를 사용합니다.
  const symbols = new Map([
    ['111221211', '0'], ['211211112', '1'], ['112211112', '2'],
    ['212211111', '3'], ['111221112', '4'], ['211221111', '5'],
    ['112221111', '6'], ['111211212', '7'], ['211211211', '8'],
    ['112211211', '9'], ['111122112', 'D'], ['121121211', '*'],
  ])

  function readLine({ width, data }, y) {
    const gray = new Uint8Array(width)
    let darkest = 255, lightest = 0
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      const ink = 255 - (data[i] + 2 * data[i + 1] + data[i + 2]) / 4
      const value = 255 - Math.round(ink * data[i + 3] / 255)
      gray[x] = value
      darkest = Math.min(darkest, value)
      lightest = Math.max(lightest, value)
    }
    if (lightest - darkest < 48) return ''

    const threshold = (darkest + lightest) / 2
    const edges = []
    for (let x = 1; x < width; x++) {
      if ((gray[x - 1] < threshold) !== (gray[x] < threshold)) edges.push(x)
    }
    // 시작·끝 기호를 포함해 9개 기호와 사이 공백 8개가 있어야 합니다.
    if (gray[0] < threshold || gray[width - 1] < threshold || edges.length !== 90) return ''
    const unit = (edges[89] - edges[0]) / (9 * 12 + 8)
    if (unit < 1 || edges[0] < unit || width - edges[89] < unit) return ''

    let decoded = ''
    for (let start = 0; start < 90; start += 10) {
      let pattern = ''
      for (let i = start; i < start + 9; i++) {
        const ratio = (edges[i + 1] - edges[i]) / unit
        if (Math.abs(ratio - 1) <= 0.4) pattern += '1'
        else if (Math.abs(ratio - 2) <= 0.4) pattern += '2'
        else return ''
      }
      const symbol = symbols.get(pattern)
      if (!symbol) return ''
      decoded += symbol
      if (start < 80 && Math.abs((edges[start + 10] - edges[start + 9]) / unit - 1) > 0.4) return ''
    }
    return /^\*D[0-9]{6}\*$/.test(decoded) ? decoded.slice(1, -1) : ''
  }

  function readBarcode(imageData) {
    const { width, height, data } = imageData ?? {}
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 118 || height < 5 ||
        data?.length !== width * height * 4) return ''

    // 다섯 줄 중 세 줄 이상 일치해야 합니다. 유효한 다른 번호가 하나라도 나오면 보류합니다.
    let candidate = '', votes = 0
    for (let i = 1; i <= 5; i++) {
      const code = readLine(imageData, Math.floor(height * i / 6))
      if (!code) continue
      if (candidate && code !== candidate) return ''
      candidate = code
      votes++
    }
    return votes >= 3 ? candidate : ''
  }

  const api = Object.freeze({ readBarcode })
  if (typeof module === 'object' && module.exports) module.exports = api
  else globalThis.LabelReader = api
})()
