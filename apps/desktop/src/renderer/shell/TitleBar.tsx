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
