# 🌊 Flood Busters! Save Splashville!

**Flood Busters! Save Splashville!** is an interactive, browser-based educational game about compound coastal flooding, climate adaptation, and community decision-making.

Over four rounds, a team manages the fictional coastal city of Splashville. Players review an uncertain forecast, discuss priorities, and vote for one of four actions:

- **Sandbags**
- **Trees & Parks**
- **Flood Wall**
- **No New Investment**

The Hazard Officer then rolls two hazard dice. Hazards represent three flood drivers:

- **Coastal:** storm surge and high tide
- **Rainfall:** heavy rain, light rain, and thunderstorms
- **River:** river overflow

Hazards from different drivers create **compound flooding** and increase the total threat. Adaptation performance depends on the flood driver, available budget, maintenance needs, and prior investments, so no single strategy is best in every round.

All costs are simplified **educational game-budget units**, not real infrastructure prices.

---

## ✨ Key Features

- Four-round collaborative decision-making game
- Coastal, rainfall, and river flood drivers
- Compound-flood events involving different drivers
- Temporary, nature-based, structural, and no-investment choices
- Sea-level-rise and Flood Wall maintenance decisions
- Recurring small-flood disruptions that accumulate over time
- Private stakeholder roles with different priorities
- AI-assisted Science Advisor and chat support with built-in fallback guidance
- Short educational questions that reinforce core concepts
- Multi-device and shared-device classroom formats
- Visual round results and a final City Report Card

---

## 🎮 Classroom Play

### Multi-device mode

One shared host screen runs the simulation, and up to four players join using phones, tablets, or laptops. The host displays a QR code and room code. Each player privately views a stakeholder role, receives guidance, and submits one vote per round.

### Shared-device mode

Players take turns using one device when individual devices are unavailable. The facilitator should keep stakeholder roles private while each player views their assigned role.

### Host steps

1. Open `index.html`.
2. Enable Classroom Mode for multi-device play, or continue in shared-device mode.
3. Create the room and display the QR code or room code.
4. Start the game after players join.
5. Review the forecast and allow discussion and voting.
6. Roll both hazard dice and discuss the results.
7. Continue through four rounds and review the City Report Card.

### Player steps

1. Scan the QR code or open `vote.html` and enter the room code.
2. Read the brief introduction to the Flood Busters team and activity.
3. Enter a unique, non-identifying nickname and select a student level.
4. Complete the short educational questions.
5. Review the private stakeholder role and Science Advisor guidance.
6. Discuss and vote during each round.
7. Complete the final educational and reflection questions.

Participation in the activity and educational questions is voluntary.

---

## 📚 Learning Objectives

By the end of the activity, students should be able to:

1. Distinguish coastal, rainfall, and river flood drivers.
2. Explain how different flood drivers can interact to create compound flooding.
3. Interpret an uncertain forecast and make a risk-based decision.
4. Compare temporary, nature-based, and structural adaptations.
5. Explain why adaptation effectiveness depends on the hazard that occurs.
6. Consider budget, maintenance, long-term value, and community priorities.
7. Explain how sea-level rise increases future coastal flood threat.
8. Describe how repeated small flood impacts can accumulate over time.

---

## 🚀 Getting Started

The front end requires no build step.

1. Publish the project folder through a web host such as GitHub Pages.
2. Confirm that both `index.html` and `vote.html` load from a public web address.
3. Deploy `Code.gs` as a Google Apps Script web app for room coordination and optional AI features.
4. Add the deployed web-app URL to `GOOGLE_SCRIPT_URL` in both `js/app.js` and `js/vote.js`.
5. For live AI guidance, add a Google AI Studio API key as `GEMINI_API_KEY` in Apps Script properties. The default model is `gemini-3.5-flash-lite`; a Gemini/Google AI subscription by itself does not authenticate API requests. Anthropic remains an optional fallback.

Multi-device play will not work when the files are opened only from a local computer.

### Classroom reports and publication charts

Classroom Mode asks the host for a classroom ID and group name. Every group in the same class should use the same classroom ID and a different group name. All raw data remains in the configured spreadsheet.

After deploying the updated `Code.gs`, run `refreshAllClassroomReports` once from the Apps Script editor and approve the requested Sheets, Docs, and Drive permissions. The script then maintains:

- `classroom_analysis`: one reproducible group-level summary row per game session;
- `publication_charts`: pre/post learning, strategy-choice, consensus/damage, and outcome figures; and
- `classroom_reports`: an index of one compact Google Docs report per classroom.

Each classroom document is updated as groups finish. To place the documents in a specific Drive folder, set the optional Script Property `CLASSROOM_REPORT_FOLDER_ID` to that folder's ID. To email the updated report after each group finishes, set the optional Script Property `CLASSROOM_REPORT_EMAIL` to the instructor or research-team email address. Player nicknames are not included in the generated classroom document or email.

### Main files

```text
index.html                 Host/shared-screen interface
vote.html                  Player-device interface
Code.gs                    Google Apps Script backend
css/style.css              Styling and responsive layout
js/game-config.js          Game settings and balance values
js/game-engine.js          Scoring and protection calculations
js/app.js                  Host-side game logic
js/vote.js                 Player joining, questions, and voting
js/strings.js              Shared educational language
```

---

## 🏫 Classroom and Privacy Note

Students see a brief introduction identifying the Flood Busters team and explaining the purpose of the educational activity. This is an information screen, not a consent gate.

The questions are classroom learning activities rather than research surveys. Students may use non-identifying nicknames, and the Flood Busters team does not collect or retain participant nicknames or responses through this classroom version. The activity does not request personal or sensitive information.

---

## ⚠️ Educational Disclaimer

Flood Busters is intended for classroom instruction, science communication, and educational demonstration. It uses a fictional city and simplified representations of flood hazards, adaptation performance, costs, and community impacts.

The game is not a forecasting system, engineering-design tool, emergency-management platform, or substitute for professional guidance. Game results should not be interpreted as predictions or estimates for real communities or infrastructure projects.

AI-generated guidance may occasionally be incomplete or incorrect. The deterministic game engine, not the AI, calculates game outcomes. For real hazards and emergency procedures, users should rely on instructors and authoritative sources.

When the Gemini API free tier is used, Google may use API content to improve its products. Advisor and chat requests include typed student text and current game context. Students should not enter names or sensitive information, and instructors should confirm that this use fits the study protocol.

---

## 👥 Research and Development Team

**Faezeh Maghsoodifar¹∗, Hamed Moftakhari¹∗, Michael Lewis¹, Joni M. Lakin², Emily Elliott³, Tina Miller-Way⁴, and Angie Dixon⁴**

¹ Department of Civil, Construction and Environmental Engineering, The University of Alabama, Tuscaloosa, Alabama, USA  
² Department of Educational Studies in Psychology, Research Methodology and Counseling, College of Education, The University of Alabama, Tuscaloosa, Alabama, USA  
³ Department of Geography, The University of Alabama, Tuscaloosa, Alabama, USA  
⁴ Dauphin Island Sea Lab, Dauphin Island, Alabama, USA

∗ Corresponding authors.

---

## 🙏 Funding Acknowledgment

Flood Busters was developed as part of an NSF CAREER-supported project, Award **2238000**, to advance flood-risk education and climate-resilience literacy.

Any opinions, findings, conclusions, or recommendations are those of the project team and do not necessarily reflect the views of the National Science Foundation.

---

## 📄 License

The software license will be finalized before public release. The QR-code generator in `js/qrcode-lib.js` is © Kazuhiko Arase and is used under the MIT License.
