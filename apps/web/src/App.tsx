import { useUiStore, type DialogKind, type Screen } from './store/uiStore';
import { CommandBar } from './ui/CommandBar';
import { EditorScreen } from './ui/EditorScreen';
import { Forecast } from './ui/Forecast';
import { GameCanvas } from './ui/GameCanvas';
import { GameDialog } from './ui/GameDialog';
import { useKeyboardControls } from './ui/hooks';
import { IntelPanel } from './ui/IntelPanel';
import { MapsDialog } from './ui/MapsDialog';
import { MapSettingsDialog } from './ui/MapSettingsDialog';
import { Menus } from './ui/Menus';
import { NewGameDialog, PlaytestDialog } from './ui/NewGameDialog';
import { GameOver, PowerBanner, TurnBanner } from './ui/Overlays';
import { TitleScreen } from './ui/TitleScreen';

/** The map fills the window; the HUD, menus and banners float over it. */
function GameScreen() {
  useKeyboardControls();
  return (
    <>
      <CommandBar />
      <main className="board">
        <GameCanvas />
        <Forecast />
        <Menus />
        <TurnBanner />
        <PowerBanner />
      </main>
      <IntelPanel />
      <GameOver />
    </>
  );
}

function CurrentScreen({ screen }: { screen: Screen }) {
  switch (screen) {
    case 'title':
      return <TitleScreen />;
    case 'game':
      return <GameScreen />;
    case 'editor':
      return <EditorScreen />;
  }
}

function CurrentDialog({ dialog }: { dialog: DialogKind }) {
  switch (dialog) {
    case 'saves':
    case 'load':
      return <GameDialog mode={dialog} />;
    case 'newGame':
      return <NewGameDialog />;
    case 'playtest':
      return <PlaytestDialog />;
    case 'maps':
      return <MapsDialog />;
    case 'mapSettings':
      return <MapSettingsDialog />;
  }
}

/**
 * The page: the main menu, which it opens on, the game or the map editor, and
 * the dialogs they can open. The dialogs stay mounted across the switch, since
 * starting or loading a game from one changes the screen before it closes.
 */
export function App() {
  const screen = useUiStore((ui) => ui.screen);
  const dialogOpen = useUiStore((ui) => ui.dialogOpen);
  const dialog = useUiStore((ui) => ui.dialog);
  return (
    <div className="app">
      <CurrentScreen screen={screen} />
      {dialogOpen && <CurrentDialog key={dialog} dialog={dialog} />}
    </div>
  );
}
