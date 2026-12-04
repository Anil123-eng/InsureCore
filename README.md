# InsureCore

### Digital Insurance Policy, Underwriting & Claims Management Platform

InsureCore is a full-stack insurance management platform built as a portfolio project to demonstrate modern web development, backend engineering, authentication, business workflows, analytics, and database integration.

It provides a digital workflow for exploring insurance products, generating illustrative quotes, managing policies, and processing claims through role-based operations.

> **Project status:** Educational portfolio / demonstration project. This application uses synthetic data and sandbox integrations. It is not intended for real insurance transactions, and it is not certified for regulatory or production insurance operations.

---

## Table of Contents

- Overview
- Key Features
- Insurance Workflows
- User Roles
- Technology Stack
- Architecture
- Project Structure
- Getting Started
- Environment Configuration
- Running the Application
- API Documentation
- Testing
- Security
- Demo Limitations
- Future Improvements
- Author

---

## Overview

Insurance operations often involve multiple disconnected processes, including customer onboarding, product selection, underwriting, policy issuance, renewals, and claims processing.

InsureCore demonstrates how these processes can be organized within a centralized digital platform using a modern frontend, REST APIs, relational data storage, and supporting analytics services.

The project focuses on:

- Full-stack application development
- REST API design and integration
- Authentication and authorization
- Role-based access control
- Database design and migrations
- Workflow and state management
- Analytics service integration
- Automated testing
- Containerized development

---

## Key Features

### Insurance Product Catalog

- Browse insurance products and categories.
- Explore illustrative premium information.
- Review coverage details, benefits, and eligibility.
- Initiate quote and application workflows.

### Authentication and Authorization

- User registration and login.
- JWT-based authentication.
- Refresh-token handling and revocation.
- Role-based access control.
- Resource-level authorization.
- Protected application routes.

### Digital Policy Management

- View policy information.
- Track policy status.
- Support policy issuance workflows.
- Manage renewals and endorsements.
- Maintain policy lifecycle information.

### Underwriting Management

- Review insurance applications.
- Evaluate eligibility and premium rules.
- Support underwriting decisions.
- Track application workflow transitions.

### Claims Management

- Submit claims.
- Manage claim evidence.
- Track assessment and review.
- Support appeals and settlement workflows.
- Maintain claim status history.

### Analytics

- Dedicated Python analytics service.
- Premium and eligibility calculations.
- Rule-based processing.
- Analytics API integration.

### Operational Features

- PostgreSQL persistence.
- Redis-based supporting infrastructure.
- Background processing.
- API documentation.
- Containerized services.
- Automated tests.

---

## Insurance Workflows

### Customer Journey

1. Register an account.
2. Sign in.
3. Browse available insurance products.
4. Review plan information.
5. Generate an illustrative quote.
6. Submit an insurance application.
7. Track application and policy status.
8. Access claims-related functionality where applicable.

### Policy Lifecycle

Application → Underwriting Review → Approval → Policy Issuance → Active Policy → Renewal or Expiry

### Claims Lifecycle

Claim Submission → Evidence Collection → Assessment → Review → Decision → Settlement

Actual workflow transitions depend on configured business rules and permissions.

---

## User Roles

InsureCore demonstrates role-oriented application access.

| Role | Responsibilities |
|---|---|
| Customer | Explore products, submit applications, view policies, and manage claims |
| Agent | Assist with customer and insurance application workflows |
| Underwriter | Review applications and make underwriting decisions |
| Administrator | Manage platform-level operations and access |

Access to protected resources is controlled by authentication and authorization rules.

---

## Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Styling | Tailwind CSS |
| Data Fetching | TanStack Query |
| Backend API | Node.js, Express |
| Analytics Service | Python, FastAPI |
| Database | PostgreSQL |
| Caching / Queues | Redis, BullMQ |
| Authentication | JWT, refresh-token handling, RBAC |
| API Documentation | OpenAPI / Swagger |
| Testing | Web tests, API tests, pytest, end-to-end testing |
| Infrastructure | Docker, Docker Compose |
| Monitoring | Prometheus and Grafana components |

---

## Architecture

InsureCore follows a service-oriented application architecture.

```text
                  ┌─────────────────────┐
                  │     Web Client      │
                  │ Next.js / React     │
                  └──────────┬──────────┘
                             │
                             ▼
                  ┌─────────────────────┐
                  │    Express API      │
                  │ Auth / REST / RBAC  │
                  └──────┬────────┬─────┘
                         │        │
                         ▼        ▼
                ┌────────────┐  ┌─────────────────┐
                │ PostgreSQL │  │ Python FastAPI  │
                │ Database  │  │ Analytics       │
                └────────────┘  └─────────────────┘
                         │
                         ▼
                ┌─────────────────┐
                │ Redis / Workers │
                │ Background Jobs │
                └─────────────────┘
```

The frontend communicates with the backend through REST APIs. The backend manages authentication, authorization, business workflows, and persistence, while the Python service provides supporting analytics and calculation functionality.

---

## Project Structure

The repository contains multiple application components and supporting infrastructure.

Core areas include:

- Web frontend
- Express backend API
- Python analytics service
- Database and migrations
- Automated tests
- Docker and infrastructure configuration
- Documentation and API specifications

Refer to the repository directories and configuration files for the current implementation layout.

---

## Getting Started

### Prerequisites

Install the following tools:

- Git
- Node.js and npm compatible with the project configuration
- Python compatible with the analytics service
- Docker Desktop with Docker Compose
- PostgreSQL and Redis, either locally or through Docker

### Clone the Repository

```bash
git clone https://github.com/Anil123-eng/InsureCore.git
cd InsureCore
```

### Configure Environment Variables

Create a local environment file using the repository's example configuration:

```powershell
Copy-Item .env.example .env
```

Review the environment variables and configure the required database, authentication, service URLs, and infrastructure settings.

**Never commit `.env` files containing secrets.**

### Start the Services

If the Docker Compose configuration is complete and configured for local development:

```bash
docker compose up --build
```

Docker Compose configuration and required environment values determine which services start and which ports are exposed.

For service-specific development commands, refer to the package scripts and Python dependency configuration included in the repository.

---

## API Documentation

The Express API provides REST endpoints for authentication, insurance products, applications, policies, and claims.

### Local Development Endpoints

| Service | URL |
|---|---|
| Frontend | http://localhost:3006 |
| Express API | http://localhost:4006 |
| Swagger API Documentation | http://localhost:4006/docs |
| Express Health Check | http://localhost:4006/healthz |
| Analytics Service | http://localhost:8004 |
| Analytics Health Check | http://localhost:8004/healthz |
| Mail Testing UI | http://localhost:8026 |

These are the configured local development ports; they may differ in other environments.

---

## Testing

The project includes testing across multiple application layers:

- Frontend tests
- Backend API tests
- Python analytics tests
- End-to-end workflow tests

Run tests using the scripts and dependency managers configured for the relevant application component.

Some API integration tests require PostgreSQL and Redis to be running and correctly configured.

Build, type-check, and test results should be verified in the current environment before being represented as passing in a release.

---

## Security

Security-focused implementation areas include:

- JWT-based authentication
- Refresh-token lifecycle management
- Token revocation
- Role-based authorization
- Resource-level permission checks
- Environment-based secret configuration
- Protected application routes
- Input validation
- Audit-oriented workflow handling

This project is an educational implementation and has not been independently security-audited or certified for production use.

---

## Demo Limitations

InsureCore is designed for learning, demonstration, and portfolio evaluation.

- Data is synthetic or demonstration-oriented.
- Premiums are illustrative and not binding insurance quotes.
- Payment processing is simulated.
- External integrations may use sandbox or mock implementations.
- Insurance workflows do not constitute real underwriting or claims decisions.
- Compliance, regulatory approval, and production security certification are outside the project's current scope.

---

## Future Improvements

- Production-grade deployment and monitoring
- Expanded integration testing
- Additional insurance product workflows
- Improved reporting and analytics
- Enhanced accessibility and responsive UI
- More comprehensive security review
- CI/CD and deployment automation refinements

---

## Author

**M. Anil**

B.Tech Computer Science Graduate | Full-Stack Developer

- GitHub: [Anil123-eng](https://github.com/Anil123-eng)
- Project Repository: [InsureCore](https://github.com/Anil123-eng/InsureCore)

---

⭐ If you find this project useful for learning full-stack development and insurance workflow design, feel free to explore the repository.
