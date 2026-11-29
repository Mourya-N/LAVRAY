import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Rocket, WifiOff } from 'lucide-react';
import { LavrayWordmark } from './BrandMarks';

interface Props {
  query?: string;
  onRetry?: () => void;
}

interface Meteor {
  x: number;
  y: number;
  size: number;
  speed: number;
}

interface Star {
  x: number;
  y: number;
  speed: number;
  size: number;
}

export const PixelRocketGame: React.FC<Props> = ({ query, onRetry }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => {
    try {
      return Number(localStorage.getItem('lavray:rocket_hi') || 0);
    } catch {
      return 0;
    }
  });
  const [gameOver, setGameOver] = useState(false);
  const [started, setStarted] = useState(false);

  const stateRef = useRef({
    rocketY: 110,
    vy: 0,
    meteors: [] as Meteor[],
    stars: [] as Star[],
    score: 0,
    frame: 0,
    running: false,
    gameOver: false
  });

  const resetGame = () => {
    const s = stateRef.current;
    s.rocketY = 110;
    s.vy = -3.2;
    s.meteors = [];
    s.score = 0;
    s.frame = 0;
    s.running = true;
    s.gameOver = false;
    setScore(0);
    setGameOver(false);
    setStarted(true);
  };

  const boost = () => {
    const s = stateRef.current;
    if (!s.running || s.gameOver) {
      resetGame();
      return;
    }
    s.vy = -4.6;
  };

  useEffect(() => {
    const s = stateRef.current;
    s.stars = Array.from({ length: 28 }, (_, i) => ({
      x: (i * 37) % 560,
      y: (i * 23) % 240,
      speed: 0.7 + (i % 3) * 0.5,
      size: i % 4 === 0 ? 3 : 2
    }));

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        boost();
      }
    };
    window.addEventListener('keydown', onKey);

    let raf = 0;
    const loop = () => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.fillStyle = '#12101B';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Pixel stars
        for (const star of s.stars) {
          if (s.running && !s.gameOver) {
            star.x -= star.speed;
            if (star.x < 0) {
              star.x = canvas.width;
              star.y = (star.y + 53) % canvas.height;
            }
          }
          ctx.fillStyle = '#A78BFA44';
          ctx.fillRect(Math.floor(star.x), Math.floor(star.y), star.size, star.size);
        }

        if (s.running && !s.gameOver) {
          s.frame += 1;
          s.vy = Math.min(5.2, s.vy + 0.24);
          s.rocketY += s.vy;

          if (s.rocketY < 8) {
            s.rocketY = 8;
            s.vy = 0;
          }
          if (s.rocketY > canvas.height - 26) {
            s.gameOver = true;
            s.running = false;
            setGameOver(true);
          }

          if (s.frame % 42 === 0) {
            const size = 16 + ((s.frame * 7) % 14);
            s.meteors.push({
              x: canvas.width + 10,
              y: 12 + ((s.frame * 37) % (canvas.height - size - 24)),
              size,
              speed: 3.2 + Math.min(4.0, s.score / 120)
            });
          }

          for (let i = s.meteors.length - 1; i >= 0; i--) {
            const m = s.meteors[i];
            m.x -= m.speed;
            // Collision check
            if (
              54 + 22 > m.x + 2 &&
              54 + 2 < m.x + m.size - 2 &&
              s.rocketY + 14 > m.y + 2 &&
              s.rocketY + 2 < m.y + m.size - 2
            ) {
              s.gameOver = true;
              s.running = false;
              setGameOver(true);
              try {
                const prev = Number(localStorage.getItem('lavray:rocket_hi') || 0);
                if (s.score > prev) {
                  localStorage.setItem('lavray:rocket_hi', String(s.score));
                  setHighScore(s.score);
                }
              } catch {
                // ignore
              }
            }
            if (m.x + m.size < 0) s.meteors.splice(i, 1);
          }

          if (s.frame % 6 === 0 && !s.gameOver) {
            s.score += 1;
            setScore(s.score);
          }
        }

        // Draw pixel meteors
        for (const m of s.meteors) {
          const x = Math.floor(m.x);
          const y = Math.floor(m.y);
          const sz = m.size;
          ctx.fillStyle = '#6B7280';
          ctx.fillRect(x + 2, y, sz - 4, sz);
          ctx.fillRect(x, y + 2, sz, sz - 4);
          ctx.fillStyle = '#4B5563';
          ctx.fillRect(x + 4, y + 4, 4, 4);
          ctx.fillRect(x + sz - 8, y + sz - 8, 4, 4);
        }

        // Draw pixel rocket (lavender & pink)
        const rx = 54;
        const ry = Math.floor(s.rocketY);
        // Flame
        if (s.frame % 4 < 2 || !s.running) {
          ctx.fillStyle = '#F472B6';
          ctx.fillRect(rx - 8, ry + 5, 6, 6);
          ctx.fillStyle = '#FBBF24';
          ctx.fillRect(rx - 12, ry + 7, 4, 2);
        }
        // Body
        ctx.fillStyle = '#E9D5FF';
        ctx.fillRect(rx, ry + 2, 18, 12);
        // Nose
        ctx.fillStyle = '#F472B6';
        ctx.fillRect(rx + 18, ry + 4, 4, 8);
        ctx.fillRect(rx + 22, ry + 6, 4, 4);
        // Fins
        ctx.fillStyle = '#C084FC';
        ctx.fillRect(rx - 2, ry, 6, 3);
        ctx.fillRect(rx - 2, ry + 13, 6, 3);
        // Window
        ctx.fillStyle = '#38BDF8';
        ctx.fillRect(rx + 10, ry + 5, 4, 4);
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-lavray-border bg-lavray-surface p-6 space-y-4 text-center">
      <div className="flex items-center justify-center gap-2 text-lavray-text">
        <WifiOff className="h-5 w-5 text-lavray-accent" />
        <h2 className="text-[16px] font-semibold">No internet connection</h2>
      </div>
      <p className="text-[12.5px] text-lavray-muted">
        {query ? `Could not reach web search for "${query}".` : 'Check your network connection.'} Press{' '}
        <kbd className="rounded bg-lavray-elevated px-1.5 py-0.5 text-[11px]">Space</kbd> or click the canvas to
        launch the pixel rocket!
      </p>

      <div className="flex items-center justify-between px-2 font-mono text-[12px] text-lavray-secondary">
        <span className="inline-flex items-center gap-1.5">
          <Rocket className="h-3.5 w-3.5 text-[#F472B6]" />
          <LavrayWordmark /> PIXEL ROCKET
        </span>
        <span>
          HI {String(highScore).padStart(5, '0')} &nbsp; {String(score).padStart(5, '0')}
        </span>
      </div>

      <div className="relative mx-auto overflow-hidden rounded-xl border border-lavray-border bg-[#12101B]">
        <canvas
          ref={canvasRef}
          width={560}
          height={240}
          onClick={boost}
          className="block w-full cursor-pointer"
          style={{ imageRendering: 'pixelated' }}
        />
        {(!started || gameOver) && (
          <div
            onClick={boost}
            className="absolute inset-0 flex flex-col items-center justify-center bg-black/45 cursor-pointer"
          >
            <div className="font-mono text-sm font-bold text-white tracking-wider">
              {gameOver ? `GAME OVER — SCORE ${score}` : 'PRESS SPACE OR CLICK TO LAUNCH'}
            </div>
            <div className="mt-1 font-mono text-[11px] text-purple-200">
              Dodge the asteroids
            </div>
          </div>
        )}
      </div>

      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-xl bg-lavray-accent px-4 py-2 text-[12.5px] font-medium text-lavray-accent-fg"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Search
        </button>
      )}
    </div>
  );
};
