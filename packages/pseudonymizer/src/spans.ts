export type Span = { start: number; end: number };

/**
 * Se queda con los trozos más largos que no se pisan y los devuelve en orden.
 * Gana el más largo porque es el que más dice: un IBAN lleva dentro una cuenta
 * y un correo puede llevar dentro un teléfono o el nombre de una empresa; si
 * se quedara el corto, el resto del dato saldría a la vista. Con la misma
 * longitud gana el primero de la lista, para que quien llama decida la
 * preferencia por el orden en que los pasa.
 */
export function longestNonOverlapping<T extends Span>(spans: readonly T[]): T[] {
  const ranked = spans
    .map((span, index) => ({ span, index }))
    .filter(({ span }) => span.end > span.start)
    .sort(
      (a, b) =>
        b.span.end - b.span.start - (a.span.end - a.span.start) ||
        a.span.start - b.span.start ||
        a.index - b.index,
    );
  // Ordenados por inicio, para buscar con bisección si un trozo pisa a otro.
  const byStart: T[] = [];
  for (const { span } of ranked) {
    let lo = 0;
    let hi = byStart.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (byStart[mid]!.start < span.start) lo = mid + 1;
      else hi = mid;
    }
    const before = byStart[lo - 1];
    const after = byStart[lo];
    if ((before && before.end > span.start) || (after && after.start < span.end)) continue;
    byStart.splice(lo, 0, span);
  }
  return byStart;
}

/**
 * Como `longestNonOverlapping`, pero lo que pisa solo en parte a otro trozo no
 * se pierde: si gana el más largo, el resto del otro saldría a la vista
 * («Leocadio Quimera» de «Leocadio Quimera Prado» cuando gana «Prado Hermanos
 * Unidos del Sur»). Los trozos que se pisan en parte se juntan en uno solo,
 * del principio del primero al final del último, con los datos del más largo.
 * Lo que queda entero dentro de otro no cambia nada: ya va tapado con él.
 */
export function coverOverlapping<T extends Span>(spans: readonly T[]): T[] {
  // Por inicio; con el mismo inicio, en el orden de la lista (`sort` es estable).
  const sorted = spans.filter((span) => span.end > span.start).sort((a, b) => a.start - b.start);
  const out: T[] = [];
  for (let i = 0; i < sorted.length; ) {
    // Un grupo: trozos que se pisan entre sí, directamente o a través de otros.
    let end = sorted[i]!.end;
    let j = i + 1;
    while (j < sorted.length && sorted[j]!.start < end) end = Math.max(end, sorted[j++]!.end);
    const group = sorted.slice(i, j);
    const kept = longestNonOverlapping(group);
    const covered = group.every((span) => kept.some((k) => k.start <= span.start && span.end <= k.end));
    if (covered) out.push(...kept);
    else {
      // El más largo; con la misma longitud, el primero, como en `longestNonOverlapping`.
      const longest = group.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a));
      out.push({ ...longest, start: sorted[i]!.start, end });
    }
    i = j;
  }
  return out;
}
