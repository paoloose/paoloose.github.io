export interface View {
  el: HTMLElement;
  /** Ctrl/Cmd+S */
  save?: () => void;
  /** Unsaved changes? Used for the leave warning. */
  dirty?: () => boolean;
  destroy?: () => void;
}
