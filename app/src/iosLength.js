// Only the two lowercase prefixes used on labels are interchangeable.
export function canonicalLabel(value) {
  return value && (value[0] === 'e' || value[0] === 'w') ? value[0].toUpperCase() + value.slice(1) : value
}

export function wrongLength(value) {
  return /^[EWMN](?:[0-9]{5}|[0-9]{7})$/.test(value)
}

// All crops from one exposure share one vote. This advisory path never
// returns a registration number or supplies a candidate to the book tracker.
export function createLengthWarningTracker() {
  let sample, conflict = false
  let previous, first = 0, hits = 0, gaps = 0
  function observe(value) {
    if (!wrongLength(value) || (sample && sample !== value)) conflict = true
    else sample = value
  }
  function finish(printed, check, ambiguous, now) {
    const blocked = printed || check || ambiguous || conflict
    const current = sample
    sample = undefined
    conflict = false
    if (blocked || now - first > 1500 || (!current && ++gaps > 2)) {
      previous = undefined
      hits = gaps = 0
    }
    if (blocked || !current) return false
    if (current !== previous) {
      previous = current
      first = now
      hits = 0
    }
    gaps = 0
    return ++hits >= 3
  }
  return { observe, finish }
}
