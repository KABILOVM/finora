/** Доля ряда (из шести), которую занимает карточка раздела в «Ещё»: на телефоне в ряду две карточки, на широком экране три. */
export interface TileShare {
  phone: 3 | 6;
  wide: 2 | 3 | 6;
}

/** Карточки последнего, неполного ряда делят его поровну: пустых мест в группе нет, сколько бы разделов в ней ни было. */
export function tileShare(index: number, count: number): TileShare {
  const restPhone = count % 2;
  const restWide = count % 3;
  const inLast = (rest: number) => index >= count - rest;
  return {
    phone: inLast(restPhone) ? 6 : 3,
    wide: inLast(restWide) ? (restWide === 1 ? 6 : 3) : 2,
  };
}
