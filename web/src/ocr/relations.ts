// Average linkage prevents a single stray positive pair from linking two paragraphs.
// Maintain each group's best partner and update only the rows affected by a merge.
export function clusters(scores: Float32Array, size: number): number[][] {
  const matrix = scores.slice()
  const groups = Array.from({ length: size }, (_, i) => [i])
  const nearest = new Int32Array(size)
  const maximum = new Float64Array(size)

  function update(i: number) {
    maximum[i] = 0
    nearest[i] = -1
    for (let j = 0; j < size; j++) {
      const score = matrix[i * size + j]
      if (i !== j && groups[j].length && score > maximum[i]) {
        maximum[i] = score
        nearest[i] = j
      }
    }
  }

  for (let i = 0; i < size; i++) update(i)
  for (let count = 1; count < size; count++) {
    let a = 0
    for (let i = 1; i < size; i++) if (maximum[i] > maximum[a]) a = i
    const b = nearest[a]
    if (b < 0) break
    const left = groups[a].length,
      right = groups[b].length
    groups[a].push(...groups[b])
    groups[b] = []
    maximum[b] = 0
    nearest[b] = -1
    for (let i = 0; i < size; i++) {
      if (!groups[i].length || i === a) continue
      const value = (matrix[i * size + a] * left + matrix[i * size + b] * right) / (left + right)
      matrix[i * size + a] = value
      matrix[a * size + i] = value
      if (nearest[i] === a || nearest[i] === b) update(i)
      else if (value > maximum[i]) {
        maximum[i] = value
        nearest[i] = a
      }
    }
    update(a)
  }
  return groups.filter((group) => group.length).map((group) => group.sort((a, b) => a - b))
}

export function betweenGroups(scores: Float32Array, size: number, groups: number[][]) {
  const n = groups.length
  const reduced = new Float32Array(n * n)
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      let sum = 0
      for (const left of groups[i]) {
        for (const right of groups[j]) sum += scores[left * size + right]
      }
      reduced[i * n + j] = sum / (groups[i].length * groups[j].length)
    }
  }
  return reduced
}

// The order matrix is antisymmetric. Moving an item past a neighbour changes
// their log likelihood by that single pair's logit.
export function readingOrder(scores: Float32Array, size: number) {
  const priority = new Float64Array(size)
  const order = Array.from({ length: size }, (_, i) => i)
  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size; j++) priority[i] += scores[i * size + j]
  }
  order.sort((a, b) => priority[b] - priority[a])
  for (let pass = 0; pass < 4; pass++) {
    let changed = false
    for (const item of [...order]) {
      const pos = order.indexOf(item)
      order.splice(pos, 1)
      let gain = 0,
        best = 0,
        target = 0
      for (let i = 0; i < order.length; i++) {
        gain += scores[order[i] * size + item]
        if (gain > best) {
          best = gain
          target = i + 1
        }
      }
      order.splice(target, 0, item)
      if (target !== pos) changed = true
    }
    if (!changed) break
  }
  return order
}
