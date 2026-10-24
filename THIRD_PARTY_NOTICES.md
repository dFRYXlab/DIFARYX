# Third-party publication notices

The root MIT license is unchanged. This file records known provenance and unresolved redistribution rights; it does not relicense data, fonts, images or trademarks. Status is for public-source distribution, not numerical or scientific validation.

| Files / family | Evidence | Publication disposition |
| --- | --- | --- |
| `public/fonts/Inter-variable.ttf` | Embedded family Inter Variable, version 4.000, copyright Inter Project Authors, SIL OFL 1.1. | Attribution/license required. The unmodified upstream [v4.0 license](https://github.com/rsms/inter/blob/v4.0/LICENSE.txt) is included as `public/fonts/OFL.txt`. Font binary unchanged. |
| `public/fonts/Inter-variable.woff2` | Distributed beside the Inter TTF; no standalone provenance receipt found in tracked source. | OFL notice added for the Inter family, but exact WOFF2 source/version must still be confirmed. Filename alone is not clearance. |
| `server/python/data/cifs/*.cif` (14 files) | All contain COD origin headers and matching COD database IDs; eight also contain explicit public-domain wording. | Publicly redistributable under the [COD CC0 policy](https://www.crystallography.net/cod/new.html), retaining embedded provenance and original-author citations. This does not cover unrelated commercial reference databases. |
| COD-derived XRD peaks in `src/data/xrdPhaseDatabase.ts` and `server/python/data/xrd_reference.db` | Source notes cite COD CIF IDs and calculated peaks; the database has 15 phases / 202 peaks. A synthetic halo is separately described. | Keep origin/calculation citations. Confirm row-level mapping and separately clear non-COD/ICDD-labeled seed records before the public gate closes. No database regenerated or scientific data changed. |
| `src/data/{ftir,raman,xps}ReferenceData.ts`; FTIR/Raman/XPS bundled reference databases; corresponding indexers | Literature citations, RRUFF IDs and NIST references; no complete redistribution-license receipt for these compiled selections. DB metadata: FTIR 7 phases / 16 peaks; Raman 10 / 39; XPS 7 / 12. | Rights review required for the actual selections/compilation and source terms. A DOI, citation or downloadable record is not by itself redistribution permission. [NIST SRD 20](https://srdata.nist.gov/xps/) explicitly refers to Standard Reference Data copyright terms. |
| `src/data/xrdWorkflowCompatibilitySeeds.ts` and reference-database labels | Includes ICDD/PDF identifiers; names/options also mention ICDD and ICSD. | Determine whether content is merely an identifier/reference, independently authored data, or copied proprietary reference content. Do not infer infringement from a label, or redistribution rights from root MIT. |
| `public/favicon.{ico,png}`, `public/logo/difaryx.png`, `public/og-banner.png`, `src/assets/hero.png` | Present in tracked source; inspected PNG files have no text provenance chunks. | Owner must confirm creator/source, publication rights and absence of private content. No claim that lack of metadata proves infringement. Do not delete active branding automatically. |
| `src/assets/react.svg`, `src/assets/vite.svg`, `public/icons.svg` | React/Vite branding and a social-icon sprite; no per-asset license/attribution receipt found. | Confirm exact upstream assets and applicable copyright/trademark conditions. Retain applicable notices; do not treat root MIT as permission to imply endorsement. |
| Synthetic example definitions / generators | `scripts/generateSampleLibrary.ts` describes generated examples; its external output directory is not part of tracked source. No standalone measurement CSV/XY/DAT files were found in tracked HEAD outside parser test fixtures. | Repository-authored synthetic code may follow root MIT, subject to owner/contributor rights. Label examples synthetic. This does not clear externally stored measurements, generated output, cited third-party tables or historical session records. |
| Package dependencies | Root/server lockfiles identify third-party packages. | Keep each dependency's license/copyright on distribution; do not replace them with MIT. A complete packaged-release notice inventory remains a separate release deliverable, not performed here. |

## Required owner decisions

1. Confirm the intended MIT release scope and contributor authority; no license text is changed here.
2. Supply evidence for the unresolved reference selections, WOFF2, branding and icon assets, or separately approve a compatible replacement/distribution decision.
3. Keep private session exports, credentials, browser profiles, customer measurements and unapproved notebook/approval records out of public source and release artifacts.

Scientific reference correctness, tenant isolation acceptance and Production release approval remain separate gates.
