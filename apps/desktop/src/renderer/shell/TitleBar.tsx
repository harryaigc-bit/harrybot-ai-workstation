/**
 * Application bar (36 px): the only top chrome of the frameless main window. The workstation identity on
 * the left and the window controls on the right — no work / project label, genre or editability badge (the
 * workspace is internal state and has no UI anywhere). The bar itself drags the window; every control inside
 * it opts out (see `.titlebar` in shell.css).
 */
import { WindowControls } from './WindowControls';

export function TitleBar(): React.ReactElement {
  return (
    <header className="titlebar" data-od-id="titlebar">
      <div className="brand">
        <span className="app-mark">H</span>
        哈睿波特 AI 工作站
      </div>
      <span className="bar-fill" />
      <WindowControls />
    </header>
  );
}
