# Warday

Почти idle PvP на большом экране. Monorepo на TypeScript.

## Структура

```
packages/
  shared/        — типы, balance.json, Colyseus schema
  server/        — Colyseus authoritative server
  arena-client/  — PixiJS (большой экран)
  phone-client/  — React (телефон-пульт)
docs/            — GDD, AI state machine
```

## Быстрый старт

Node.js **уже установлен** (`C:\Program Files\nodejs`), но часто не добавлен в PATH.

### 1. Починить PATH (один раз)

```powershell
powershell -ExecutionPolicy Bypass -File scripts/setup-path.ps1
```

Закройте и откройте PowerShell заново.

Или вручную добавьте в PATH пользователя:
- `C:\Program Files\nodejs`
- `%APPDATA%\npm`

### npm/pnpm блокируется PowerShell

Если видите ошибку про `npm.ps1` и Execution Policies — **один раз** выполните:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

Это безопасная стандартная настройка для разработки. После этого `npm` и `pnpm` заработают.

**Без смены политики** можно вызывать `.cmd` напрямую:

```powershell
npm.cmd --version
pnpm.cmd install
pnpm.cmd dev
```

Или используйте `scripts\dev.cmd` — он уже обходит эту проблему.

### 2. Запуск проекта

**Если `pnpm` не распознаётся** — используйте скрипт (PATH настраивать не нужно):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\dev.ps1
```

Или двойной клик по `scripts\dev.cmd`.

**Если PATH уже настроен:**

```bash
pnpm dev
```

Откроются:

| Сервис | URL |
|--------|-----|
| Arena (Pixi) | http://localhost:5173 |
| Phone (React) | http://localhost:5174 |
| Colyseus | ws://localhost:2567 |

1. Запустите **arena** на большом экране / второй вкладке
2. Откройте **phone**, соберите машину → «В бой»
3. Машина появится на арене и начнёт патрулировать овал

## Скрипты

- `pnpm dev` — все пакеты в dev-режиме
- `pnpm build` — сборка
- `pnpm typecheck` — проверка типов

## Документация

- [GDD](docs/gdd.md)
- [AI State Machine](docs/ai-state-machine.md)
