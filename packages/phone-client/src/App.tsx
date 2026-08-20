import { useEffect, useMemo, useState } from 'react';
import { Client, Room } from '@colyseus/sdk';
import {
  ArenaState,
  UnitState,
  balance,
  DEFAULT_WS_PORT,
  type ChassisId,
  type PersonalityId,
  type PlayerBuild,
  type WeaponId,
} from '@warday/shared';

type Screen = 'create' | 'battle';

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ?? `http://${window.location.hostname}:${DEFAULT_WS_PORT}`;

const COLORS = ['#00f0ff', '#ff3366', '#a855f7', '#facc15', '#22c55e', '#fb923c'];

const chassisOptions = Object.values(balance.chassis);
const weaponOptions = Object.values(balance.weapons);
const personalityOptions = Object.values(balance.personalities);

export function App() {
  const [screen, setScreen] = useState<Screen>('create');
  const [error, setError] = useState<string | null>(null);
  const [room, setRoom] = useState<Room<ArenaState> | null>(null);
  const [unit, setUnit] = useState<UnitState | null>(null);
  const [overloadLeft, setOverloadLeft] = useState(0);

  const [build, setBuild] = useState<PlayerBuild>({
    name: 'Боец',
    chassisId: 'mech',
    weaponId: 'machinegun',
    personalityId: 'berserk',
    color: COLORS[0],
  });

  const overloadReady = overloadLeft <= 0;

  useEffect(() => {
    if (!overloadLeft) return;
    const timer = window.setInterval(() => {
      setOverloadLeft((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [overloadLeft]);

  const hpPercent = useMemo(() => {
    if (!unit || unit.maxHp <= 0) return 0;
    return Math.round((unit.hp / unit.maxHp) * 100);
  }, [unit]);

  async function joinBattle() {
    setError(null);
    try {
      const client = new Client(SERVER_URL);
      const nextRoom = await client.joinOrCreate<ArenaState>('arena', {
        role: 'phone',
        build,
      });

      const myUnit = nextRoom.state.units.get(nextRoom.sessionId);
      if (myUnit) setUnit(myUnit);

      nextRoom.onStateChange((state) => {
        const fresh = state.units.get(nextRoom.sessionId);
        if (fresh) setUnit(fresh);
      });

      setRoom(nextRoom);
      setScreen('battle');
    } catch (cause) {
      setError('Не удалось подключиться к серверу. Запустите pnpm dev в корне.');
      console.error(cause);
    }
  }

  function sendOverload() {
    if (!room || !overloadReady || !unit?.alive) return;
    room.send('overload');
    setOverloadLeft(balance.timings.overload.cooldownSec);
  }

  function sendUlt() {
    if (!room || !unit?.alive) return;
    room.send('ult');
  }

  if (screen === 'create') {
    return (
      <div className="app">
        <div className="hero">
          <h1>Warday</h1>
          <p>Собери машину и отправь её на арену.</p>
        </div>

        <div className="card">
          <h2>Сборка</h2>

          <div className="field">
            <label htmlFor="name">Имя</label>
            <input
              id="name"
              maxLength={16}
              value={build.name}
              onChange={(e) => setBuild({ ...build, name: e.target.value })}
            />
          </div>

          <div className="field">
            <label htmlFor="chassis">Корпус</label>
            <select
              id="chassis"
              value={build.chassisId}
              onChange={(e) =>
                setBuild({ ...build, chassisId: e.target.value as ChassisId })
              }
            >
              {chassisOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} — {item.role}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="weapon">Оружие</label>
            <select
              id="weapon"
              value={build.weaponId}
              onChange={(e) =>
                setBuild({ ...build, weaponId: e.target.value as WeaponId })
              }
            >
              {weaponOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="personality">Характер</label>
            <select
              id="personality"
              value={build.personalityId}
              onChange={(e) =>
                setBuild({ ...build, personalityId: e.target.value as PersonalityId })
              }
            >
              {personalityOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Цвет</label>
            <div className="color-row">
              {COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  className={`color-swatch ${build.color === color ? 'active' : ''}`}
                  style={{ background: color }}
                  onClick={() => setBuild({ ...build, color })}
                  aria-label={`Цвет ${color}`}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="card preview">
          <div className="preview-orbit">
            <div className="preview-core" style={{ boxShadow: `0 0 18px ${build.color}` }} />
          </div>
          <div>
            <div style={{ fontWeight: 700 }}>{build.name || 'Боец'}</div>
            <div style={{ opacity: 0.65, fontSize: '0.9rem' }}>
              {balance.chassis[build.chassisId].name} · {balance.weapons[build.weaponId].name}
            </div>
          </div>
        </div>

        {error && <p className="error">{error}</p>}

        <button type="button" className="btn btn-primary" onClick={joinBattle}>
          В бой
        </button>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="hero">
        <h1>{unit?.name ?? build.name}</h1>
        <p>Твоя машина на арене. Смотри большой экран.</p>
      </div>

      <div className="card">
        <div className="preview" style={{ marginBottom: 14 }}>
          <div className="preview-orbit">
            <div
              className="preview-core"
              style={{
                boxShadow: `0 0 18px ${build.color}`,
                opacity: unit?.alive ? 1 : 0.45,
              }}
            />
          </div>
          <div>
            <div className="status-pill">
              <span className="status-dot" />
              {unit?.alive ? 'Жив' : `Респавн ~${Math.ceil(unit?.respawnInSec ?? 0)} сек`}
            </div>
          </div>
        </div>

        <div className="stat-row">
          <span>HP</span>
          <span>
            {unit?.hp ?? 0}/{unit?.maxHp ?? 0}
          </span>
        </div>
        <div className="hp-bar" aria-hidden>
          <div className="hp-fill" style={{ width: `${hpPercent}%` }} />
        </div>

        <div className="stat-row" style={{ marginTop: 12 }}>
          <span>Киллы</span>
          <span>{unit?.kills ?? 0}</span>
        </div>
        <div className="stat-row">
          <span>Серия</span>
          <span>{unit?.streak ?? 0}</span>
        </div>
        {unit?.overloaded && (
          <div className="stat-row">
            <span>Перегрузка</span>
            <span style={{ color: '#7ef9ff' }}>активна</span>
          </div>
        )}
      </div>

      <div className="card">
        <h2>Управление</h2>
        <div className="actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!unit?.alive || !overloadReady}
            onClick={sendOverload}
          >
            {overloadReady
              ? 'Перегрузка'
              : `Перегрузка (${overloadLeft}с)`}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={!unit?.alive}
            onClick={sendUlt}
          >
            Аварийный протокол
          </button>
        </div>
      </div>
    </div>
  );
}
