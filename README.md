# SpeakGov - AI-Powered Government Services Assistant

**Making government services more accessible through conversational Arabic AI.**

SpeakGov is an academic team project developed at Bethlehem University. It combines a cross-platform mobile application, a real-time Arabic voice assistant, a backend API, an independent Rasa NLU service, and a separate web-based administration system to simplify access to government services.

This repository contains the **citizen services and voice assistant backend** of the SpeakGov platform.

## Project Components

SpeakGov consists of four main components:

- **Citizen Mobile Application:** A cross-platform React Native and Expo application for accessing government services and interacting with the Arabic voice assistant.

  [View Mobile Application Repository](https://github.com/Ahmadismail03/front_govee)

- **Citizen Services Backend (This Repository):** REST APIs, real-time voice processing, AI integration, authentication, appointment management, and notifications.

- **Rasa NLU Service:** An independent Python/Rasa project responsible for Arabic intent classification. 

- **Government Services Admin Dashboard:** A separate bilingual web-based administration system consisting of a React/Vite web application and its own Express API. The admin API shares the PostgreSQL database with the citizen services backend.

## Overview

Accessing government services can involve long waiting times, complicated procedures, and difficulty finding accurate information. These challenges can be particularly significant for older adults and people with limited technical experience.

SpeakGov enables citizens to interact with government services using a mobile interface or natural spoken Arabic. Users can discover services, learn about required documents and fees, and manage appointments without navigating complex forms.

## Demo Video

A demonstration of SpeakGov's Arabic voice assistant,
real-time speech recognition, and appointment booking workflow.

https://github.com/user-attachments/assets/321e803e-c656-4058-9254-08662ffbe015

## Screenshots

### Citizen Mobile Application

<p align="center">
  <img src="screenshots/home.jpeg" width="230" alt="SpeakGov home screen" />
  <img src="screenshots/voice.png" width="230" alt="Arabic voice assistant" />
  <img src="screenshots/otp.png" width="230" alt="OTP verification screen" />
</p>
<p align="center"><em>Home screen · Arabic voice assistant · SMS OTP verification</em></p>

### SMS Notifications

<p align="center">
  <img src="screenshots/sms.jpeg" width="340" alt="SMS verification, appointment cancellation and booking confirmation messages" />
</p>
<p align="center"><em>SMS notifications for OTP verification, appointment confirmation, and cancellation.</em></p>

### Admin Dashboard

![Admin dashboard showing government service management](screenshots/admin.jpeg)

*Service management, pricing, appointments, analytics, user management, voice sessions, and audit logs.*

## Key Features

### Citizen Mobile Application

- Browse and search government services.
- View required documents, service fees, and service information.
- Book, reschedule, and cancel appointments.
- Interact with an Arabic voice assistant in real time.
- Receive SMS confirmations, reminders, cancellation notices, and updates.
- Use an Arabic or English interface.

### Conversational AI

- **Real-time speech streaming:** audio is transmitted through WebSockets rather than waiting for a complete recording.
- **Speech recognition:** Google Cloud Speech-to-Text converts spoken Arabic into text.
- **Intent detection:** Rasa identifies actions such as inquiries, booking, rescheduling, and cancellation.
- **Semantic search:** Azure OpenAI embeddings help match natural-language requests to relevant government services, even when the wording differs from the official service name.
- **Stateful conversations:** the assistant maintains context across multiple interaction steps.
- **Voice responses:** text-to-speech converts system responses into spoken Arabic.

### Independent Rasa NLU Service

The natural language understanding layer is implemented as a separate Rasa project. It receives transcribed Arabic speech for intent classification, allowing the backend to select the appropriate workflow. The project contains training data, model artifacts, pipeline configuration, domain definitions, an actions directory, and tests. Appointment execution and identity verification remain under backend control.

### Government Services Admin Dashboard

The administration system is a separate web application with a dedicated backend, rather than part of the citizen mobile application.

- Manage government services, categories, required documents, fees, pricing, and active status.
- Browse and filter appointments and update appointment status.
- Search the citizen directory by national ID, phone number, or name.
- Monitor voice sessions and their statuses.
- View analytics for services, appointments, active voice sessions, and most requested services.
- Review administrative audit logs.
- Manage officer accounts, usernames, and password resets (admin role only).
- Authenticate administrators using JWT and enforce admin/officer permissions on the API.
- Support Arabic and English, RTL layouts, localized data grids, and light/dark themes.

## System Architecture

SpeakGov uses a hybrid AI architecture that separates language understanding from business operations. AI components interpret requests and identify relevant services, while backend rules control appointment operations, identity verification, and database updates.

```mermaid
flowchart TD
    U[Citizen] --> M[React Native Mobile App]
    O[Admin / Officer] --> A[React Admin Web Dashboard]
    M <-->|REST API / WebSocket| B[Citizen Services Backend]
    A <-->|REST API / JWT| AB[Dedicated Admin Express API]
    B <-->|Streaming speech recognition| S[Google Cloud Speech-to-Text]
    B <-->|Intent classification| R[Independent Rasa NLU Service]
    B <-->|Semantic matching| E[Azure OpenAI Embeddings]
    B --> D[Decision Engine]
    D <--> P[(Shared PostgreSQL Database)]
    AB <-->|Prisma ORM| P
    D --> N[OTP and Notifications]
    D --> T[Text-to-Speech]
    T --> B
```

The citizen services backend and the dedicated admin API access the same PostgreSQL database through Prisma. Database migrations are owned by `gov-ai-agent`; the admin API uses the existing schema and generates its own Prisma client. The admin web application communicates with its own API, not directly with the citizen services backend.

The diagram presents a high-level logical architecture, rather than an exact deployment topology.

### Why a Hybrid AI Architecture?

Government service workflows require predictable behavior. SpeakGov uses AI for speech recognition, intent classification, and semantic matching, but sensitive operations remain governed by deterministic backend business logic. The AI does not independently authorize appointments or bypass verification requirements.

## Example Voice Interaction

A citizen says:

> بدي أحجز موعد لتغيير مكان السكن
>
> I want to book an appointment to change my address.

The assistant identifies the booking intent and guides the citizen through the required steps:

1. Requests the citizen's ID number and phone number when verification is required.
2. Sends an SMS one-time password (OTP) and verifies the submitted code.
3. Identifies the relevant government service.
4. Guides the citizen through selecting an appointment date and time.
5. Confirms the appointment and sends an SMS confirmation.

For informational requests, the assistant can provide required documents and service fees without initiating a booking.

## Technology Stack

| Layer | Technologies |
| --- | --- |
| Mobile application | React Native, Expo, TypeScript |
| Mobile state and networking | Zustand, Axios, SecureStore, AsyncStorage, i18next |
| Admin web application | React 19, TypeScript, Vite, Material UI, MUI X Data Grid, React Router, i18next, Zustand, Recharts, Axios |
| Dedicated admin API | Node.js, TypeScript, Express, Prisma, Zod, bcrypt, JWT |
| Citizen services backend | Node.js, Express.js, TypeScript |
| Shared database | PostgreSQL, Prisma ORM |
| Real-time communication | WebSockets, react-native-live-audio-stream |
| Speech recognition | Google Cloud Speech-to-Text |
| Natural language understanding | Rasa, Python |
| Semantic search | Azure OpenAI embeddings |
| Speech synthesis | Text-to-Speech |
| Authentication and authorization | JWT, RBAC, OTP |
| Notifications | SMS and email integrations |
| Testing | Jest, Supertest |

## Security and Access Control

- JWT-based authentication for protected API operations.
- Role-based access control (RBAC) enforced by the dedicated admin API for admin and officer accounts.
- Administrator sign-in with username and password and JWT-based API authentication.
- SMS OTP verification for identity-sensitive workflows.
- Audit logs for tracking system operations.
- Backend-controlled validation and execution of appointment actions.

## Performance Optimizations

- Streaming speech recognition to support responsive voice interaction.
- Silence detection during voice processing.
- Cached speech responses to reduce repeated synthesis requests.
- Cached cloud access tokens to avoid unnecessary authentication calls.
- Shared service data caching in the mobile application to reduce duplicate requests.
- In-memory conversation state for multi-step interactions.

These techniques are designed to reduce redundant processing, response latency, and cloud API usage.

## Backend Repository Structure

```text
gov-ai-agent/
├── demo/             # Project demonstration video
├── screenshots/      # Application screenshots
├── prisma/           # Database schema and migrations
├── scripts/          # Seeding and audio generation scripts
├── src/              # Backend application source code
├── tests/            # Automated tests
├── .env.example      # Environment configuration template
├── package.json      # Dependencies and npm scripts
├── jest.config.ts    # Test configuration
└── tsconfig.json     # TypeScript configuration
```

## Rasa NLU Project Structure

The following structure belongs to the separate local `gov-voice` project, not this backend repository:

```text
gov-voice/
├── actions/          # Custom action infrastructure
├── data/             # Training data
├── models/           # Model artifacts
├── tests/            # Rasa tests
├── config.yml        # Pipeline configuration
├── credentials.yml   # Channel configuration
├── domain.yml        # Domain definitions
├── endpoints.yml     # Service endpoint configuration
└── semantic_test.py  # Semantic test script
```

The Rasa source code and trained models are not included in this public repository.

## Admin Dashboard Project Structure

The administration system is maintained separately from this repository:

```text
.
├── admin-backend/       # Dedicated Express API and Prisma schema
└── admin-dashboard/     # React, TypeScript, and Vite web application
```

The admin API provides service management, appointment management, citizen directory, voice session monitoring, analytics, audit logs, and administrator account management endpoints under `/admin`. Its default local port is `4100`, while the web application normally runs on port `5173`.

The admin system requires an up-to-date shared PostgreSQL schema and an existing administrator account. Database migrations must be applied through the citizen services backend, not the admin project.

## Getting Started

### Prerequisites

- Node.js and npm
- PostgreSQL database
- Access to a configured Rasa service with the SpeakGov intent model
- Credentials for the speech, embedding, and notification integrations used by the backend

### Citizen Services Backend Installation

```bash
git clone https://github.com/aseelmujahed/gov-ai-agent.git
cd gov-ai-agent
npm ci
```

Create a local `.env` file using `.env.example` as a reference. Configure the database connection and the external service settings required by your environment.

Generate the Prisma client and apply database migrations:

```bash
npm run prisma:generate
npm run prisma:migrate
```

If sample data is needed, review the seed scripts before running:

```bash
npm run seed
```

Start the development server:

```bash
npm run dev
```

### Available Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start the backend in development mode |
| `npm run build` | Compile TypeScript |
| `npm start` | Start the backend |
| `npm test` | Run automated tests |
| `npm run prisma:studio` | Open Prisma Studio |
| `npm run seed:services` | Seed government service data |

The full voice experience requires the mobile application, the separate Rasa NLU service with its trained model, and configured external services in addition to this backend. Since the Rasa project is not publicly available, cloning this repository alone is not sufficient to reproduce the complete voice workflow. The admin web application and its dedicated API are also run separately against the shared database.

### Running the Separate Admin System

These commands apply to the separate administration project, not this repository. Configure `admin-backend/.env` with the shared `DATABASE_URL`, a secure `ADMIN_JWT_SECRET`, and the appropriate CORS origin. Node.js 20 or later is required for the admin project.

Start the admin API:

```bash
cd admin-backend
npm install
npm run prisma:generate
npm run dev
```

From the administration project root in a second terminal, start the web dashboard:

```bash
cd admin-dashboard
npm install
npm run dev
```

The default API URL is `http://localhost:4100/admin` and the default web URL is `http://localhost:5173`. Sign in using an existing administrator account. Do not run database migrations from the admin project.

## Project Team

Developed collaboratively by:

- Aseel Mujahed
- Jilan Mousa
- Ahmad Ismail

**Bethlehem University**  
Faculty of Applied Sciences, Technology and Engineering

---

SpeakGov aims to make digital government services simpler, clearer, and more accessible through natural voice interaction.
