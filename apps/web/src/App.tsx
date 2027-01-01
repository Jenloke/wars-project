import { useUiStore, type DialogKind } from './store/uiStore';
import { CommandBar } from './ui/CommandBar';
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
 * The page: the main menu, which it opens on, or the game, and the dialogs
 * either can open. The dialogs stay mounted across the switch, since starting
 * or loading a game from one changes the screen before it closes.
 */
export function App() {
  const screen = useUiStore((ui) => ui.screen);
  const dialogOpen = useUiStore((ui) => ui.dialogOpen);
  const dialog = useUiStore((ui) => ui.dialog);
  return (
    <div className="app">
      {screen === 'title' ? <TitleScreen /> : <GameScreen />}
      {dialogOpen && <CurrentDialog key={dialog} dialog={dialog} />}
    </div>
  );
}
