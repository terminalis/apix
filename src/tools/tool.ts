export interface ToolEvent {
  x: number;
  y: number;
  sx: number;
  sy: number;
  alt: boolean;
  shift: boolean;
}

export interface Tool {
  id: string;
  label: string;
  key: string;
  icon: string;
  cursor: string;
  down?(e: ToolEvent): void;
  move?(e: ToolEvent): void;
  up?(e: ToolEvent): void;
  cursorAt?(e: ToolEvent): string;
  overlay?(ctx: CanvasRenderingContext2D): void;
  options?(): HTMLElement;
  optionsKey?(): string;
  activate?(): void;
  deactivate?(): void;
  keydown?(e: KeyboardEvent): boolean;
}
