/** Команды навигации по меню (клавиатура и геймпад) */
export type NavDir = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back'

export const KEY_TO_NAV: Record<string, NavDir> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Enter: 'confirm',
  NumpadEnter: 'confirm',
  Space: 'confirm',
  Escape: 'back',
}
