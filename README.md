<a id="readme-top"></a>

<div align="center">

<img src="public/icons/icon.svg" alt="Check Spot logo" width="96" height="96" />

# Check Spot

### Tasks, calendar, notes and reminders in one calm, offline-first workspace.

*Powerful without becoming complicated.*

<br />

[![Live Demo](https://img.shields.io/badge/%F0%9F%9A%80_Live_Demo-check--spot--eta.vercel.app-111827?style=for-the-badge)](https://check-spot-eta.vercel.app/)

[![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/)
[![PWA](https://img.shields.io/badge/PWA-Installable-5A0FC8?style=flat-square&logo=pwa&logoColor=white)](docs/pwa-installation.md)
![Offline First](https://img.shields.io/badge/Offline--First-IndexedDB-0F766E?style=flat-square)
![No Account Needed](https://img.shields.io/badge/Account-Not_Required-374151?style=flat-square)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

<br />

[**Live Demo**](https://check-spot-eta.vercel.app/) &nbsp;·&nbsp;
[**Features**](#-features) &nbsp;·&nbsp;
[**Architecture**](#-architecture) &nbsp;·&nbsp;
[**Getting Started**](#-getting-started) &nbsp;·&nbsp;
[**Roadmap**](#-limitations-and-roadmap)

</div>

<br />

<details>
  <summary><b>📑 Table of Contents</b></summary>
  <ol>
    <li><a href="#-about-the-project">About the Project</a></li>
    <li><a href="#-features">Features</a></li>
    <li><a href="#-architecture">Architecture</a></li>
    <li><a href="#-built-with">Built With</a></li>
    <li><a href="#-project-structure">Project Structure</a></li>
    <li><a href="#-getting-started">Getting Started</a></li>
    <li><a href="#-testing">Testing</a></li>
    <li><a href="#-limitations-and-roadmap">Limitations and Roadmap</a></li>
    <li><a href="#-feedback">Feedback</a></li>
    <li><a href="#-license">License</a></li>
    <li><a href="#-contact">Contact</a></li>
  </ol>
</details>

---

## ✨ About the Project

**Check Spot** is a modern, offline-first productivity app that brings **task management, calendar planning, independent notes, natural-language task input and configurable reminders** into a single workspace.

The idea is simple: productivity tools should be powerful without becoming complicated. Check Spot is built around:

- 🔒 **Local-first persistence** – your data lives in your browser's IndexedDB, not on someone else's server.
- 🧼 **A clean, minimal interface** – practical functionality without clutter.
- 📱 **Access everywhere** – responsive on desktop and mobile, and installable as a PWA.
- 🚫 **No account, no cloud backend** – open it and start working.

> [!NOTE]
> Data is stored locally on each device. There is currently no automatic cloud backup or cross-device synchronisation.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 🧩 Features

### ✅ Task Management

| Capability | Details |
| :-- | :-- |
| **Core actions** | Create, edit, complete and delete tasks |
| **Multiple lists** | Organise work across separate task lists and move tasks between them |
| **Planning** | Priorities, due dates and reminders |
| **Recurrence** | Configurable recurring tasks |
| **Smart categories** | Active tasks are sorted automatically into **Previous**, **Today**, **Later** and **No Due Date** |
| **Focus** | Expand and collapse categories; view and manage completed tasks |

### 📅 Calendar Workspace

- Dedicated monthly calendar view with month navigation and a quick return to today
- See the tasks assigned to any individual date
- Create tasks directly from a selected date
- Assign existing tasks to calendar dates, with **no duplicate task records**

### 📝 Independent Notes

- Create, edit, delete and search notes
- Notes exist **independently** of tasks
- Link multiple notes to tasks, and tasks to notes, and jump between them
- Deleting a task does **not** automatically delete its associated notes

### 🧠 Smart Input

Type a task the way you would say it, and Check Spot works out the details.

- Recognises **dates, times and relative durations**
- Understands common expressions such as *tomorrow*, weekdays and time-based instructions
- **Preview** what was recognised before saving, then edit or reject any interpretation
- Parsed **locally**, with no external AI API required

### ⏰ Reminders and Alarms

- Task-specific reminders with centralised scheduling and persistence
- Built-in alarm tones: **Classic, Digital, Chime, Siren, Pulse**
- Upload your own **custom audio**
- Adjustable volume and snooze duration, plus snooze and dismiss controls
- Browser notifications where supported

> [!WARNING]
> Browser-based reminders are **not guaranteed** to fire when the application and browser are completely closed. Native Windows and Android alarm integrations are planned future work, not current functionality.

### 🎨 Themes and Experience

- Light, dark and automatic theme selection
- Responsive desktop and mobile layout
- Minimal, organised interface

### 📴 Offline-First and PWA

- Installable Progressive Web App (see [PWA installation guide](docs/pwa-installation.md))
- Offline application shell with locally bundled resources
- IndexedDB persistence for offline task and note management
- Offline Smart Input
- PWA update handling

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 🏗 Architecture

Check Spot follows a **feature-oriented architecture** with a clear separation of concerns, so it stays modular and maintainable as features grow.

```mermaid
flowchart LR
    A["UI Components"] --> B["Hooks"]
    B --> C["Feature Services"]
    C --> D["Repositories"]
    D --> E[("IndexedDB")]
```

| Layer | Responsibility |
| :-- | :-- |
| **Components** | UI rendering and user interactions |
| **Hooks** | Feature-level state and interactions |
| **Services** | Business logic and application operations |
| **Repositories** | Database access and persistence |
| **IndexedDB** | Local data storage in the browser |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 🛠 Built With

| Technology | Purpose |
| :-- | :-- |
| [![React](https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB)](https://react.dev/) | UI library |
| [![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/) | Type-safe application code |
| [![Vite](https://img.shields.io/badge/Vite-646CFF?style=flat-square&logo=vite&logoColor=white)](https://vitejs.dev/) | Dev server and build tooling |
| [![IndexedDB](https://img.shields.io/badge/IndexedDB-Local_Storage-0F766E?style=flat-square)](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) | Local, offline data persistence |
| [![CSS](https://img.shields.io/badge/CSS-1572B6?style=flat-square&logo=css3&logoColor=white)](https://developer.mozilla.org/en-US/docs/Web/CSS) | Styling and theming |
| [![PWA](https://img.shields.io/badge/PWA-5A0FC8?style=flat-square&logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/) | Installable, offline-capable app |
| [![npm](https://img.shields.io/badge/npm-CB3837?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/) | Package management |
| [![Git](https://img.shields.io/badge/Git-F05032?style=flat-square&logo=git&logoColor=white)](https://git-scm.com/) | Version control |

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 📂 Project Structure

<details>
<summary><b>Click to expand the full project tree</b></summary>

<br />

```text
Check-Spot/
├── .gitignore
├── docs/
│   ├── legacy-single-file-reference.md
│   └── pwa-installation.md
├── index.html
├── package-lock.json
├── package.json
├── public/
│   └── icons/
│       ├── icon-192.png
│       ├── icon-512-maskable.png
│       ├── icon-512.png
│       └── icon.svg
├── src/
│   ├── app/
│   │   └── App.tsx
│   ├── components/
│   │   └── Sheet.tsx
│   ├── db/
│   │   ├── database.ts
│   │   ├── repositories.ts
│   │   ├── runtime.ts
│   │   └── schema.ts
│   ├── features/
│   │   ├── calendar/
│   │   │   ├── calendarDates.ts
│   │   │   ├── components/
│   │   │   │   └── CalendarWorkspace.tsx
│   │   │   └── hooks/
│   │   │       └── useCalendarTasks.ts
│   │   ├── lists/
│   │   │   ├── components/
│   │   │   │   ├── ListManager.tsx
│   │   │   │   └── ListTabs.tsx
│   │   │   ├── hooks/
│   │   │   │   └── useLists.ts
│   │   │   └── listService.ts
│   │   ├── notes/
│   │   │   ├── components/
│   │   │   │   └── NotesWorkspace.tsx
│   │   │   ├── hooks/
│   │   │   │   └── useNotes.ts
│   │   │   └── noteService.ts
│   │   ├── reminders/
│   │   │   ├── alarmEngine.ts
│   │   │   ├── alarmSettingsService.ts
│   │   │   ├── components/
│   │   │   │   ├── AlarmInterface.tsx
│   │   │   │   └── AlarmSettingsPanel.tsx
│   │   │   ├── notificationService.ts
│   │   │   ├── reminderRuntime.ts
│   │   │   ├── reminderScheduler.ts
│   │   │   └── reminderTypes.ts
│   │   ├── smart-input/
│   │   │   ├── components/
│   │   │   │   └── RecognitionPreview.tsx
│   │   │   ├── parser/
│   │   │   │   ├── dateParser.ts
│   │   │   │   ├── durationParser.ts
│   │   │   │   ├── normalizer.ts
│   │   │   │   └── timeParser.ts
│   │   │   ├── recognitionService.ts
│   │   │   └── useSmartInput.ts
│   │   └── tasks/
│   │       ├── components/
│   │       │   ├── CompletedTasks.tsx
│   │       │   ├── TaskActions.tsx
│   │       │   ├── TaskCard.tsx
│   │       │   ├── TaskInput.tsx
│   │       │   └── TaskList.tsx
│   │       ├── hooks/
│   │       │   └── useTasks.ts
│   │       ├── taskCategories.ts
│   │       ├── taskDateFields.ts
│   │       ├── taskEvents.ts
│   │       ├── taskService.ts
│   │       └── taskTypes.ts
│   ├── main.tsx
│   ├── styles/
│   │   └── global.css
│   └── vite-env.d.ts
├── tests/
│   ├── calendar.test.mjs
│   ├── database.test.mjs
│   ├── notes.test.mjs
│   ├── reminder-system.test.mjs
│   ├── smart-input.test.mjs
│   ├── task-categories.test.mjs
│   ├── task-list.test.mjs
│   └── task-reminder.test.mjs
├── tsconfig.app.json
├── tsconfig.json
├── tsconfig.node.json
└── vite.config.ts
```

</details>

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 🚀 Getting Started

The fastest way to try Check Spot is the **[live demo](https://check-spot-eta.vercel.app/)**. To run it locally:

### Prerequisites

- [Node.js](https://nodejs.org/) with npm
- [Git](https://git-scm.com/)

### Installation

```bash
git clone https://github.com/smukherjee-07/Check-Spot.git
cd Check-Spot
npm install
npm run dev
```

Then open the local URL printed in your terminal.

### Available Commands

These are the expected project commands:

| Command | What it does |
| :-- | :-- |
| `npm run dev` | Start the development server |
| `npm test` | Run the test suites |
| `npm run typecheck` | Run TypeScript type checking |
| `npm run build` | Create a production build |
| `npm run preview` | Preview the production build locally |

```bash
npm test
npm run typecheck
npm run build
npm run preview
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 🧪 Testing

The `tests/` directory contains suites covering the core of the application:

| Suite | Area covered |
| :-- | :-- |
| `database.test.mjs` | Database and persistence |
| `notes.test.mjs` | Notes |
| `reminder-system.test.mjs` | Reminder system |
| `smart-input.test.mjs` | Smart Input parsing |
| `task-categories.test.mjs` | Task categories |
| `task-list.test.mjs` | Task lists |
| `task-reminder.test.mjs` | Task reminders |
| `calendar.test.mjs` | Calendar |

Run them all with:

```bash
npm test
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 🧭 Limitations and Roadmap

Being upfront about what exists today versus what is planned.

### Current Limitations

- Data remains local to each device.
- Automatic cross-device synchronisation is not implemented.
- Browser alarms cannot guarantee execution when the browser and application are completely closed.
- Native Windows and Android alarm integrations are not yet implemented.

### Planned Work

> [!IMPORTANT]
> Everything below is **planned**, not implemented.

- [ ] Native Windows application
- [ ] Native Android application
- [ ] Platform-level background reminders
- [ ] Direct distribution through GitHub Releases
- [ ] Improved application update mechanisms
- [ ] Cross-device synchronisation, if implemented in a future version

See the [open issues](https://github.com/smukherjee-07/Check-Spot/issues) for bugs and proposed features.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 💬 Feedback

Check Spot is a personal project. Found a bug or have an idea? [Open an issue](https://github.com/smukherjee-07/Check-Spot/issues) and I'll take a look.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 📄 License

Distributed under the MIT License. See [`LICENSE`](LICENSE) for more information.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

---

## 📬 Contact

**Soumallaya Mukherjee** · [@smukherjee-07](https://github.com/smukherjee-07)

Project link: [github.com/smukherjee-07/Check-Spot](https://github.com/smukherjee-07/Check-Spot)
&nbsp;·&nbsp; Live demo: [check-spot-eta.vercel.app](https://check-spot-eta.vercel.app/)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<div align="center">
  <sub>Built with care for people who just want to get things done. ✅</sub>
</div>