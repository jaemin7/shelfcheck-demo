(() => {
  'use strict'

  // 116 모듈을 4px씩 그려 가상 라벨의 바코드와 표지 축소본에 함께 사용한다.
  const symbols = '0123456789D*'
  const patterns = [0x034, 0x121, 0x061, 0x160, 0x031, 0x130,
    0x070, 0x025, 0x124, 0x064, 0x019, 0x094]

  function drawBars(code, stroke) {
    let x = 0
    for (const char of '*' + code + '*') {
      const pattern = patterns[symbols.indexOf(char)]
      for (let i = 0; i < 9; i++) {
        const w = pattern & (256 >> i) ? 2 : 1
        if (i % 2 === 0) stroke(x, w)
        x += w
      }
      x++
    }
  }

  function thumbnail(code) {
    let path = ''
    drawBars(code, (x, w) => { path += 'M' + x + ' 0h' + w + 'v22h-' + w + 'Z' })
    return '<svg viewBox="0 0 116 22" aria-hidden="true"><path d="' + path + '"/></svg>'
  }

  const cellWidth = 48, cellHeight = 80, start = 152, top = 158
  function paper(ctx, w, h) {
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#12171b'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 65px Arial, sans-serif'
  }

  function paint(canvas, barcode, printed) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    paper(ctx, canvas.width, canvas.height)
    drawBars(barcode, (x, w) => ctx.fillRect(88 + x * 4, 32, w * 4, 112))
    for (let i = 0; i < printed.length; i++) {
      ctx.fillText(printed[i], start + (i + 0.5) * cellWidth, top + cellHeight / 2)
    }
  }

  // 가상 서가의 고정 글자 크기와 위치에만 맞춘 간단한 문자 판독기.
  // 브라우저마다 폰트가 다르므로 같은 환경에서 한 글자씩 비교용 표본을 만든다.
  const references = new Map()
  function templates() {
    if (references.size) return references
    const sample = document.createElement('canvas')
    sample.width = cellWidth
    sample.height = cellHeight
    const ctx = sample.getContext('2d', { willReadFrequently: true })
    for (const char of 'D0123456789') {
      paper(ctx, cellWidth, cellHeight)
      ctx.fillText(char, cellWidth / 2, cellHeight / 2)
      references.set(char, ctx.getImageData(0, 0, cellWidth, cellHeight).data)
    }
    return references
  }

  function readCharacter(pixels) {
    let best = Infinity, runnerUp = Infinity, symbol = ''
    for (const [char, pattern] of templates()) {
      let distance = 0
      for (let i = 0; i < pixels.length; i += 4) {
        distance += Math.abs(pixels[i] - pattern[i])
      }
      if (distance < best) {
        runnerUp = best
        best = distance
        symbol = char
      } else if (distance < runnerUp) runnerUp = distance
    }
    // 흐리거나 모양이 모호한 글자를 억지로 확정하지 않는다.
    const max = 255 * cellWidth * cellHeight
    return best < max * .04 && runnerUp - best > max * .012 ? symbol : ''
  }

  function read(canvas) {
    const ctx = canvas.getContext('2d')
    const barcode = globalThis.LabelReader.readBarcode(ctx.getImageData(0, 24, 640, 128))
    let printed = ''
    for (let i = 0; i < 7; i++) {
      const pixels = ctx.getImageData(start + cellWidth * i, top, cellWidth, cellHeight)
      printed += readCharacter(pixels.data)
    }
    return { printed: /^D\d{6}$/.test(printed) ? printed : '', barcode }
  }

  globalThis.DemoLabel = Object.freeze({ thumbnail, paint, read })
})()
