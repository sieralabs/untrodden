import { useState } from 'react';
import { samplePuzzle } from '../shared/puzzle.ts';
import { Grid } from './Grid.tsx';
import { ResultCard } from './ResultCard.tsx';
import { Heatmap } from './Heatmap.tsx';

type Screen = 'start' | 'play' | 'result';

export function App() {
  const [screen, setScreen] = useState<Screen>('start');

  return (
    <main className="trail">
      <p className="eyebrow">
        Daily trail · <time>{samplePuzzle.date}</time>
      </p>
      <h1>UNTRODDEN</h1>
      {screen === 'start' && (
        <>
          <p>Find the path nobody else took.</p>
          <p>
            Today’s target: <strong>{samplePuzzle.target}</strong>
          </p>
          <button className="action" onClick={() => setScreen('play')}>
            Start trail
          </button>
        </>
      )}
      {screen === 'play' && (
        <>
          <h2>Plot your trail</h2>
          <p>
            Drag across cells to add them. Target:{' '}
            <strong>{samplePuzzle.target}</strong>
          </p>
          <Grid puzzle={samplePuzzle} />
          <button className="action" onClick={() => setScreen('result')}>
            Preview result
          </button>
        </>
      )}
      {screen === 'result' && (
        <>
          <ResultCard />
          <Heatmap />
          <button className="action" onClick={() => setScreen('start')}>
            Back to start
          </button>
        </>
      )}
    </main>
  );
}
