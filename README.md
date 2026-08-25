# Flood Busters

**Flood Busters** is a browser-based serious game for learning about compound coastal flooding, climate adaptation, and stakeholder decision-making.

This repository accompanies the SoftwareX Original Software Publication:

> **Flood Busters: An Agent-guided serious game for compound coastal flooding and climate-adaptation decisions**

Players manage the fictional coastal city of **Splashville** over four rounds. They review uncertain forecasts, discuss adaptation options, make collective decisions, and respond to coastal, rainfall, and river flood hazards.

All numerical outcomes are calculated by a deterministic game engine. Optional LLM-assisted features provide contextual guidance, question answering, and post-game support without modifying the game calculations.

## Key Features

- Four-round collaborative gameplay
- Coastal, rainfall, and river flood drivers
- Compound flooding from multiple hazard drivers
- Multiple adaptation strategies and stakeholder roles
- Sea-level-rise and maintenance decisions
- Single-device and synchronized classroom modes
- LLM-assisted Science Advisor and chat support
- Post-game and classroom-response summaries
- Deterministic fallback guidance
- Structured session logging

## Software Architecture

Flood Busters consists of a browser client and backend services.

The **browser client** provides the user interface, stakeholder interaction, adaptation decisions, hazard generation, deterministic game logic, and visual feedback.

The **backend services**, implemented with Google Apps Script, support classroom synchronization, session logging, Google Sheets integration, and optional LLM communication.

The LLM-assisted components include:

- **Science Advisor** — provides role-aware guidance based on the current game state;
- **Chat Assistant** — answers questions about game rules, flood concepts, and adaptation strategies; and
- **Post-game and Survey Analysis** — summarizes decisions, outcomes, and classroom responses.

LLM outputs do not control or modify numerical game outcomes.

## Access and Use

Flood Busters runs directly in a modern web browser and does **not** require installation, compilation, or local software setup.

### Single-Device Mode

Single-device mode runs entirely in the browser and can be used for demonstrations, outreach, or small-group activities.

### Classroom Mode

Classroom mode supports synchronized multi-device gameplay. A facilitator creates a room, and players join using a room code or QR code.

Classroom synchronization requires an internet connection.

## Technology

- HTML5
- CSS3
- JavaScript
- Google Apps Script
- Google Sheets
- External LLM API
- Git

## Repository Structure

```text
.
├── index.html
├── vote.html
├── Code.gs
├── css/
├── js/
├── README.md
├── LICENSE
└── CITATION.cff
```


## Reproducibility

The game calculations are implemented independently of the LLM-assisted components. This separation allows the numerical game outcomes to remain reproducible even when LLM-generated text varies.

For research use, cite the tagged software release corresponding to the version used in the study.

## Citation

If you use Flood Busters in research, teaching, or related work, please cite the software repository and the associated manuscript.

**Associated manuscript**

Maghsoodifar, F., Moftakhari, H., Lewis, M., Lakin, J. M., Elliott, E., Miller-Way, T., & Dixon, A.  
*Flood Busters: An Agent-guided serious game for compound coastal flooding and climate-adaptation decisions.*  
Manuscript submitted to **SoftwareX**.

The final citation and DOI will be added after publication.


## License

Flood Busters is released under the **MIT License**.

See [`LICENSE`](LICENSE) for details.

## Authors

- Faezeh Maghsoodifar
- Hamed Moftakhari
- Michael Lewis
- Joni M. Lakin
- Emily Elliott
- Tina Miller-Way
- Angie Dixon

## Contact

**Faezeh Maghsoodifar**  fmaghsoodifar@crimson.ua.edu

**Hamed Moftakhari**  hmoftakhari@ua.edu

## Funding

Development of Flood Busters was supported by NSF CAREER Award **2238000** to Hamed Moftakhari.
