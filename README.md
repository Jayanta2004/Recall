# Recall: AI flashcards

Recall turns your lecture notes, PDF slides or just a topic name into flashcards and quizzes using Claude. It then schedules your reviews with spaced repetition, so you study each card right before you would forget it.

It is a full-stack web app: a React frontend and a Node.js backend. Your Claude API key stays on the backend and is never sent to the browser.

## Features

**Create decks**
- **Quick create**: type a topic on the dashboard and get 10 cards in one click.
- **Generate from your material**: paste notes, upload a PDF (up to 30 MB) or name a topic. Choose 5 to 50 cards, a difficulty (intro, standard or advanced) and an optional focus.
- Make decks by hand, add and edit cards, and import decks a classmate exported.

**Study**
- **Spaced-repetition review**: flip a card and rate it Again, Hard, Good or Easy (keys 1 to 4). Each button shows when you'll see the card again. When a deck is done, Recall offers the next deck with cards due.
- **Explain this**: Claude explains the answer in plain language, with an example and a memory aid.
- **Quiz mode**: multiple-choice questions. Claude writes the wrong answers when it creates the cards.
- **Written practice**: type the answer in your own words, and Claude grades it on meaning and gives feedback.
- Flag hard cards and practise only those, or practise a whole deck. "Cram" makes every card due before an exam.

**Track**
- A dashboard with cards due today, your streak, retention, reviews done today and a 7-day forecast.
- Mastery for each deck, a library you can filter by subject, and search across every card (press `/`).
- Export a deck to Recall JSON, or to a file that Anki and Quizlet can import.

**Design**
- A clean "liquid glass" look in purple and green, with light and dark modes.
- A sidebar you can collapse to icons (press `[`), and a layout that works on phones.

**Private without a login**
- Each browser gets its own private decks automatically. A private key lets you open them on another device.

## Requirements

- [Node.js](https://nodejs.org) 20.12 or newer
- A Claude API key from the [Claude Console](https://platform.claude.com/settings/keys). Everything except the AI features works without one.

## How to run

Run these commands in a terminal, in the `Recall` folder.

**1. Install the dependencies** (only needed once):

```powershell
npm run setup
```

**2. Add your API key.** Copy the example settings file:

```powershell
Copy-Item backend\.env.example backend\.env
```

Open `backend\.env` and put your key after the equals sign:

```
ANTHROPIC_API_KEY=your-key-here
```

`backend\.env` is listed in `.gitignore`, so your key won't be committed.

**3. Start the app:**

```powershell
npm run dev
```

This starts the backend and the frontend together. Open **http://localhost:5173** in your browser. Press `Ctrl+C` in the terminal to stop.

If you change `backend\.env` while the app is running, stop it and run `npm run dev` again.

### Other commands

| Command | What it does |
|---|---|
| `npm start` | Builds the frontend and serves the whole app from the backend at http://localhost:8787 |
| `npm test` | Runs the backend tests (scheduler and statistics) |
| `npm run build` | Builds the frontend into `frontend/dist` |
| `npm run upload-data` | Copies the decks on this computer to the database in `DATABASE_URL` (see Deploying) |

### Your data

Recall has no sign-up or login, but every visitor's decks are private.

- On the first visit, the server gives the browser a random private key, kept in a cookie. Everything that browser creates is saved under that key, and nobody else can see or change it.
- On your computer, each key's decks and review history are saved in their own file, `backend/data/users/<key>.json`. When deployed, they are saved in the database instead. New visitors start with a sample deck, which is only saved once they change something.
- **Using another device:** open **Your data** in the sidebar, copy your key, and on the other device paste it under "Open your decks from another device". Keep the key private: anyone who has it can see and change those decks.
- If you clear your browser's cookies, use your saved key the same way to get your decks back.

**Upgrading from an older version:** older versions kept every deck in one shared file, `backend/data/db.json`. On first start, Recall moves that file to a private key and writes the key to `backend/data/MIGRATED-KEY.txt`. Paste that key on the Your data page to open your old decks, then delete the text file.


## Project structure

```
Recall/
├── backend/                 Node.js + Express + TypeScript API
│   ├── .env.example         copy to .env and add your key
│   └── src/
│       ├── server.ts        REST API routes
│       ├── claude.ts        Claude calls: generate, explain, grade
│       ├── srs.ts           spaced-repetition scheduler
│       ├── stats.ts         dashboard statistics
│       ├── db.ts            private storage for each visitor: files, or Postgres
│       ├── upload-data.ts   copies local decks to the database (npm run upload-data)
│       ├── sample.ts        sample deck for first run
│       └── *.test.ts        tests
├── frontend/                React + Vite + TypeScript
│   └── src/
│       ├── App.tsx          app shell, sidebar, routing
│       ├── api.ts           typed client for the backend
│       ├── pages/           Dashboard, Library, Generate, DeckDetail, Study, Quiz, Write, Search, MyData
│       ├── components/      UI pieces, icons, bar chart
│       └── styles.css       theme and layout
├── frontend/vercel.json     Vercel settings: forwards /api to Render
├── render.yaml              Render settings for the backend
└── package.json             scripts that run both apps
```
