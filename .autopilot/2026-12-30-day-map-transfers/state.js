window.STATE =
{
  "slug": "day-map-transfers",
  "dir": "2026-12-30-day-map-transfers",
  "title": "Карта дня и трансферы",
  "mode": "full",
  "depth": "normal",
  "polish": null,
  "tier": "T1",
  "briefFile": "2026-12-30-brief.md",
  "memoryFile": "AGENTS.md",
  "skillDir": "C:/Users/McHomak/.agents/skills/autopilot",
  "startedAt": "2026-12-30T10:35:53.040Z",
  "updatedAt": "2026-12-30T11:05:10.427Z",
  "finishedAt": "2026-12-30T11:05:10.427Z",
  "stages": [
    {
      "id": "preflight",
      "status": "done",
      "startedAt": "2026-12-30T10:35:53.040Z",
      "finishedAt": "2026-12-30T10:36:19.569Z"
    },
    {
      "id": "manifest",
      "status": "done",
      "startedAt": "2026-12-30T10:36:19.569Z",
      "finishedAt": "2026-12-30T10:37:29.372Z"
    },
    {
      "id": "briefing",
      "status": "skipped",
      "reason": "полный автомат — самобрифинг",
      "note": "полный автомат — самобрифинг"
    },
    {
      "id": "spec",
      "status": "done",
      "startedAt": "2026-12-30T10:37:29.372Z",
      "finishedAt": "2026-12-30T10:38:09.533Z"
    },
    {
      "id": "plan",
      "status": "done",
      "startedAt": "2026-12-30T10:38:09.533Z",
      "finishedAt": "2026-12-30T10:39:00.948Z",
      "note": "3 таска, ярус T1"
    },
    {
      "id": "build",
      "status": "done",
      "startedAt": "2026-12-30T10:39:00.948Z",
      "finishedAt": "2026-12-30T10:52:44.195Z"
    },
    {
      "id": "review",
      "status": "done",
      "startedAt": "2026-12-30T10:45:39.116Z",
      "finishedAt": "2026-12-30T10:52:44.195Z"
    },
    {
      "id": "final",
      "status": "done",
      "startedAt": "2026-12-30T10:52:44.195Z",
      "finishedAt": "2026-12-30T11:05:10.427Z"
    }
  ],
  "requirements": {
    "total": 10,
    "done": 10,
    "inTicket": 0,
    "inSpec": 0,
    "placeholder": 0,
    "deferred": 0,
    "dropped": 0
  },
  "tickets": [
    {
      "id": "01",
      "title": "Карта и компактная программа",
      "requirements": [
        "R01",
        "R02",
        "R03",
        "R07",
        "R10i"
      ],
      "blockedBy": [],
      "wave": 1,
      "zone": [
        "workspace/map-view.*",
        "trip-editor.tsx"
      ],
      "status": "done",
      "retries": 0,
      "repairs": 0,
      "handoffs": 0,
      "startedAt": "2026-12-30T10:39:00.948Z",
      "finishedAt": "2026-12-30T11:05:10.427Z",
      "commit": "33e2d1f"
    },
    {
      "id": "02",
      "title": "Расчёт и добавление трансфера",
      "requirements": [
        "R04",
        "R05",
        "R06"
      ],
      "blockedBy": [],
      "wave": 1,
      "zone": [
        "workspace/map-transfer-panel.*",
        "day-route-map.tsx"
      ],
      "status": "done",
      "retries": 0,
      "repairs": 0,
      "handoffs": 0,
      "startedAt": "2026-12-30T10:39:00.948Z",
      "finishedAt": "2026-12-30T11:05:10.427Z",
      "commit": "d16389d"
    },
    {
      "id": "03",
      "title": "Проверка и выпуск",
      "requirements": [
        "R07",
        "R08",
        "R09"
      ],
      "blockedBy": [],
      "wave": 1,
      "zone": [
        "backend/app/maps.py",
        "backend/app/config.py",
        "backend/tests/test_maps.py",
        "compose.deploy.yaml",
        "production deployment"
      ],
      "status": "done",
      "retries": 0,
      "repairs": 0,
      "handoffs": 0,
      "startedAt": "2026-12-30T10:40:21.336Z",
      "finishedAt": "2026-12-30T11:05:10.427Z",
      "commit": "5391112"
    }
  ],
  "singlePass": null,
  "tests": {
    "passed": 715,
    "failed": 0
  },
  "debt": {
    "placeholders": [],
    "assumptions": [
      "Трансфер предлагается в свободном промежутке между соседними точками маршрута.",
      "Обзорные карты доступны в клиентской редакции."
    ],
    "emptyEnv": []
  },
  "additions": [],
  "coverage": {
    "found": 2,
    "fixed": 2,
    "deferred": 0
  },
  "concerns": [],
  "reviewers": {
    "manifestSpec": "coverage",
    "craft": "craft",
    "visual": "visual"
  },
  "blind": {
    "matched": 10,
    "drift": [],
    "note": "Локальная независимая проверка и отдельная авторизованная проверка на сервере"
  }
}
