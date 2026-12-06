import { useState } from 'react';
import { generate } from '../shared/puzzle.ts';
import { Grid } from './Grid.tsx';
import { ResultCard } from './ResultCard.tsx';
import { Heatmap } from './Heatmap.tsx';

type Screen = 'start' | 'play' | 'result';

function todayPuzzle() {
  return generate(new Date().toISOString().slice(0, 10));
}

export function App() {
  const [screen, setScreen] = useState<Screen>('start');
  const [puzzle, setPuzzle] = useState(todayPuzzle);

  function openDailyScreen(nextScreen: 'start' | 'play') {
    setPuzzle(todayPuzzle());
    setScreen(nextScreen);
  }

  return (
    <main className="trail">
      <p className="eyebrow">
        Daily trail · <time>{puzzle.date}</time>
      </p>
      <h1>UNTRODDEN</h1>
      {screen === 'start' && (
        <>
          <p>Find the path nobody else took.</p>
          <p>
            Today’s target: <strong>{puzzle.target}</strong>
          </p>
          <button className="action" onClick={() => openDailyScreen('play')}>
            Start trail
          </button>
        </>
      )}
      {screen === 'play' && (
        <>
          <h2>Plot your trail</h2>
          <p>
            Drag across cells to add them. Target:{' '}
            <strong>{puzzle.target}</strong>
          </p>
          <Grid puzzle={puzzle} />
          <button className="action" onClick={() => setScreen('result')}>
            Preview result
          </button>
        </>
      )}
      {screen === 'result' && (
        <>
          <ResultCard />
          <Heatmap />
          <button className="action" onClick={() => openDailyScreen('start')}>
            Back to start
          </button>
        </>
      )}
    </main>
  );
}
