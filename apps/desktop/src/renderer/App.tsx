/**
 * Root Application Component
 *
 * M14: renders the application shell (title bar, U1, module host). Pages and services are mounted by
 * the shell's module registry; see shell/modules.tsx.
 */

import { AppShell } from './shell/AppShell';
import './App.css';

function App(): React.ReactElement {
  return <AppShell />;
}

export default App;
