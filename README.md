# DIFARYX

**Scientific Workflow Intelligence for Materials Characterization**

*From experimental signals to defensible scientific decisions.*

Developed by **dFRYX LAB**

---

## Overview

DIFARYX is a scientific software project designed for experimental researchers, materials scientists, and research and development teams.

It brings experimental signal processing, multi-technique materials characterization, scientific evidence management, and research documentation into a unified scientific workspace.

DIFARYX aims to bridge the gap between experimental data analysis and scientifically defensible conclusions through structured, traceable, and reproducible research workflows.

This repository contains the current development and demonstration implementation of DIFARYX.

## Analytical Techniques

DIFARYX is designed around a multi-technique materials characterization architecture.

| Technique | Scientific Application |
| --- | --- |
| XRD | X-ray diffraction, crystallographic and phase characterization |
| XPS | Surface composition and chemical-state characterization |
| FTIR | Molecular bonding and functional-group characterization |
| Raman | Vibrational characterization and local structural analysis |

Each analytical technique has dedicated processing workflows, scientific evidence models, interpretation boundaries, and validation requirements.

## Core Capabilities

### Experimental Data Processing

- Experimental signal import and inspection
- Interactive scientific data visualization
- Technique-specific signal processing
- Feature extraction and peak detection
- Processing parameter management
- Scientific reference-data integration

### Scientific Evidence Management

- Structured experimental evidence
- Experimental condition tracking
- Evidence provenance
- Evidence quality assessment
- Technique-specific scientific claim boundaries
- Scientific validation requirements

### Multi-Technique Analysis

- Dedicated analytical workspaces
- Cross-technique evidence review
- Complementary scientific evidence assessment
- Multi-technique interpretation workflows
- Identification of analytical limitations and validation gaps

### Research Workspace

- Scientific project management
- Experimental and analytical sessions
- Notebook Lab
- Scientific report preparation
- Analysis history
- Research documentation

These capabilities reflect the current development scope and vary in implementation maturity and scientific validation.

## Scientific Workflow

```text
Experimental Data
        ↓
Signal Processing
        ↓
Feature Extraction
        ↓
Scientific Evidence
        ↓
Evidence Assessment
        ↓
Scientific Interpretation
        ↓
Validation
        ↓
Scientific Documentation
```

DIFARYX is designed to preserve the relationship between experimental conditions, processing parameters, analytical observations, interpretations, and scientific conclusions throughout the research workflow.

## Design Principles

### Evidence First

Scientific conclusions must remain grounded in experimental evidence.

### Deterministic Computation

Numerical processing should remain inspectable, reproducible, and scientifically meaningful.

### Scientific Traceability

Experimental observations, analytical methods, processing decisions, and scientific interpretations should remain distinguishable and traceable.

### Multi-Technique Integration

Different characterization techniques provide complementary forms of scientific evidence. Their contributions must be evaluated according to their respective analytical capabilities and limitations.

### Bounded Scientific Claims

Scientific interpretations must remain within the boundaries of available evidence, experimental conditions, reference data, and validation status.

### Reproducibility

Scientific workflows should preserve the information required to review, reproduce, and evaluate analytical results.

## System Architecture

```mermaid
flowchart TD
    A[Experimental Data] --> B[Scientific Processing]

    B --> C1[XRD]
    B --> C2[XPS]
    B --> C3[FTIR]
    B --> C4[Raman]

    C1 --> D[Scientific Evidence]
    C2 --> D
    C3 --> D
    C4 --> D

    D --> E[Evidence Quality Assessment]
    E --> F[Multi-Technique Evidence Review]
    F --> G[Scientific Interpretation]
    G --> H[Scientific Workspace]

    H --> I[Notebook Lab]
    H --> J[Scientific Reports]
    H --> K[Research Records]
```

The architecture separates experimental data processing, scientific evidence management, interpretation, validation, and research documentation.

## Technology Stack

**Application**

- React
- TypeScript
- Vite
- Tailwind CSS

**Backend and Scientific Infrastructure**

- Python
- FastAPI
- Node.js
- Express
- Scientific signal-processing modules
- Scientific reference-data integration
- Structured evidence and provenance models

**Development and Validation**

- TypeScript
- Vitest
- Scientific validation utilities
- Automated and manual testing workflows

## Local Development

Install dependencies:

```bash
npm install
```

Start the development application:

```bash
npm run dev
```

Build the application:

```bash
npm run build
```

Run TypeScript validation:

```bash
npm run typecheck
```

Additional configuration may be required for backend services and specific workspace runtime modes.

See [Repository Structure](docs/REPOSITORY_STRUCTURE.md) for technical documentation and implementation boundaries.

## Project Status

**Active Development — Demonstration Prototype**

DIFARYX is currently under active research and development.

The existing implementation demonstrates multi-technique materials characterization, scientific processing workflows, structured evidence management, and research documentation.

The repository contains both browser-based demonstration components and backend scientific service modules.

The current implementation is not a production-ready commercial release. Scientific validation, operational reliability, data persistence, software distribution, and release readiness remain subject to further development and verification.

## Development Roadmap

- Expanded scientific processing capabilities
- Improved analytical methods and scientific algorithms
- Additional materials characterization techniques
- Enhanced scientific reference-data integration
- Advanced multi-technique analysis
- Reproducible analytical workflows
- Reliable scientific project persistence
- Scientific notebook and report integration
- Research data management
- Scientific software interoperability
- Standalone software distribution

The roadmap represents the intended development direction rather than currently released functionality.

## Scientific Responsibility

DIFARYX is designed to support scientific research and experimental analysis.

It does not replace qualified scientific judgment, established analytical standards, or independent experimental verification.

Scientific processing results, reference assignments, material interpretations, and research conclusions must be independently reviewed and validated by researchers.

## Development History

The initial DIFARYX prototype was developed during OpenAI Build Week using Codex with GPT-5.6.

The project continues to evolve as an independent scientific software development initiative focused on materials characterization and experimental research workflows.

## Repository Status

This repository is currently maintained as a private development repository.

Public availability remains subject to technical, privacy, licensing, and redistribution requirements.

See [Public Readiness](docs/PUBLIC_READINESS.md) for additional information.

## License

The existing software is governed by the [MIT License](LICENSE).

Third-party scientific data, reference materials, dependencies, and other assets remain subject to their respective licensing and redistribution requirements.

See [Third-Party Notices](THIRD_PARTY_NOTICES.md) for additional information.

---

**DIFARYX**

Materials Characterization · Scientific Computing · Research Workflows

Developed by **dFRYX LAB**

[Website](https://dfryxlab.xyz) · [GitHub](https://github.com/dFRYXlab)
