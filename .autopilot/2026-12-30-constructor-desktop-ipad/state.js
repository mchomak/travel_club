window.STATE =
{
  "slug": "constructor-desktop-ipad",
  "dir": "2026-12-30-constructor-desktop-ipad",
  "title": "Конструктор для ПК и iPad",
  "mode": "full",
  "depth": "normal",
  "polish": null,
  "tier": "T1",
  "briefFile": "2026-12-30-brief.md",
  "memoryFile": "AGENTS.md",
  "skillDir": "C:/Users/McHomak/.agents/skills/autopilot",
  "startedAt": "2026-12-30T17:56:54.612Z",
  "updatedAt": "2026-12-30T19:01:18.031Z",
  "finishedAt": "2026-12-30T19:01:18.031Z",
  "stages": [
    {
      "id": "preflight",
      "status": "done",
      "startedAt": "2026-12-30T17:56:54.612Z",
      "finishedAt": "2026-12-30T17:56:54.612Z"
    },
    {
      "id": "manifest",
      "status": "done",
      "startedAt": "2026-12-30T17:56:54.612Z",
      "finishedAt": "2026-12-30T17:56:54.612Z"
    },
    {
      "id": "briefing",
      "status": "done",
      "startedAt": "2026-12-30T17:56:54.612Z",
      "finishedAt": "2026-12-30T17:56:54.612Z"
    },
    {
      "id": "spec",
      "status": "done",
      "startedAt": "2026-12-30T17:56:54.612Z",
      "finishedAt": "2026-12-30T17:58:15.538Z"
    },
    {
      "id": "plan",
      "status": "done",
      "startedAt": "2026-12-30T17:58:15.538Z",
      "finishedAt": "2026-12-30T17:58:15.538Z"
    },
    {
      "id": "build",
      "status": "done",
      "startedAt": "2026-12-30T17:58:15.538Z",
      "finishedAt": "2026-12-30T18:38:33.061Z"
    },
    {
      "id": "review",
      "status": "done",
      "startedAt": "2026-12-30T18:16:48.462Z",
      "note": "Повторные тесты после исправлений. Backend: 461 прошёл.",
      "finishedAt": "2026-12-30T18:38:33.061Z"
    },
    {
      "id": "final",
      "status": "done",
      "startedAt": "2026-12-30T18:38:33.061Z",
      "note": "Сервер, визуальная приёмка ПК и iPad и тест сохранения фото проверены.",
      "finishedAt": "2026-12-30T19:01:18.031Z"
    }
  ],
  "tickets": [
    {
      "id": "01",
      "title": "Основные разделы",
      "zone": "Constructor",
      "wave": 1,
      "status": "done",
      "blockedBy": [],
      "startedAt": "2026-12-30T17:58:15.538Z",
      "finishedAt": "2026-12-30T18:38:33.061Z",
      "commit": "e4dc783"
    },
    {
      "id": "02",
      "title": "Клиентская редакция",
      "zone": "Constructor и Website",
      "wave": 1,
      "status": "done",
      "blockedBy": [],
      "startedAt": "2026-12-30T17:58:15.538Z",
      "finishedAt": "2026-12-30T18:38:33.061Z",
      "commit": "e4dc783"
    },
    {
      "id": "03",
      "title": "Выпуск и приёмка",
      "zone": "Сервер",
      "wave": 2,
      "status": "done",
      "blockedBy": [
        "01",
        "02"
      ],
      "startedAt": "2026-12-30T18:38:33.061Z",
      "finishedAt": "2026-12-30T19:01:18.031Z",
      "commit": "d4c560e"
    }
  ],
  "coverage": {
    "missing": [],
    "note": "Независимая сверка brief и spec завершена"
  },
  "reviewers": {
    "brief": "coverage",
    "craft": "craft"
  },
  "tests": {
    "passed": 1258,
    "failed": 1
  },
  "blind": {
    "matched": 14,
    "drift": [],
    "note": "Бриф проверен независимо. Доработки описания и новой заметки проверены на рабочем маршруте. Визуальная приёмка прошла на ПК и в обеих ориентациях iPad."
  }
}
