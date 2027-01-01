declare module 'svgcanvas' {
  export class Context {
    constructor(options: { width: number; height: number; ctx: CanvasRenderingContext2D });
    getSvg(): SVGElement;
  }
  export interface Context extends CanvasRenderingContext2D {}
}
