/** True when the phone asks for less motion. The menus and the 3D views both read it here. */
export function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
