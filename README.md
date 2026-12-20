# PBG - lokale fotowerkplaats

Een lokale dashboard-app om foto's te bewerken en converteren. De backend en frontend zijn gescheiden:

- `backend/`: Python, FastAPI en rembg voor lokale beeldverwerking.
- `frontend/`: React, TypeScript en Vite voor het dashboard.

De originele foto's worden niet opgeslagen. De eerste achtergrondverwijdering of smart-select kan langer duren: rembg downloadt dan eenmalig het model `u2net`. Daarna kan de app lokaal en offline werken.

## Benodigdheden

- Python 3.12+ voor ontwikkeling; Python 3.13 voor de reproduceerbare Windows-executable
- Node.js 20.19+ of 22.12+

## Starten

Open twee terminals vanuit de projectmap.

### Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload
```

De API is beschikbaar op <http://127.0.0.1:8000>; de interactieve API-documentatie staat op <http://127.0.0.1:8000/docs>.

### Frontend

```powershell
cd frontend
npm ci
npm run dev
```

Open de lokale URL die Vite toont (standaard <http://localhost:5173>). API-verzoeken lopen via Vite naar de backend op `127.0.0.1:8000`.

## Windows-executable bouwen

De releasebuild gebruikt een vastgezette Python 3.13 dependency-set en de npm-lockfile:

```powershell
py -3.13 -m venv backend\.venv
backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-lock-win-py313.txt
.\backend\build_windows.ps1
```

De executable staat in de hoofdmap van het project als `PBG.exe`; de build plaatst de benodigde runtimebestanden in `PBG_runtime` ernaast. Laat deze map staan om PBG te kunnen starten. Start `PBG.exe` om de app lokaal in je browser te openen op <http://localhost:8765>. De server luistert alleen op de lokale computer; een eigen domeinnaam of extern IP-adres is niet nodig. Sluit het consolevenster om PBG af te sluiten. De Windows-buildworkflow voert de backendtests uit en bewaart de executable en runtimebestanden als buildartifact.

## Werkruimtes

### PromoCie / Influencie

- **Achtergrond verwijderen:** batchverwerking en transparante PNG-resultaten. Klik op een resultaat om de selectie met een herstel- of verwijderpenseel aan te passen.
- **Smart-select:** trek een kader rond het onderwerp. Het lokale `u2net`-model maakt de eerste selectie; verfijn het transparante resultaat daarna met de penseeleditor.
- **Zwart-wit:** zet foto's om naar grijstinten.
- **Converteren:** converteer HEIC/HEIF, JPEG, PNG en WebP naar PNG, JPG of PDF. PDF's kunnen worden gecombineerd of als losse PDF's in een ZIP worden gedownload.

### DressCie

- **Logo's upscalen:** verwerk één afbeelding naar TIFF of JPG. Kies de fysieke afdrukbreedte; de export wordt op 300 DPI berekend en behoudt de verhoudingen. Lanczos is de snelle standaard. Optioneel kan Real-ESRGAN ×4 worden gebruikt; de eerste keer downloadt de app een geverifieerd Windows/Vulkan-pakket van circa 45 MB. AI-upscaling vraagt een Vulkan-geschikte GPU, is begrensd op 8 megapixels invoer en vergroot maximaal 4×.
- **Vector converter:** traceer één afbeelding in volle kleur naar echte SVG-, PDF- of EPS-paden. Vectoren schalen zonder DPI-verlies; kleurvlakken en kleine details kunnen bij het traceren worden vereenvoudigd, dus controleer het bestand voor drukwerk. SVG, EPS en PDF kunnen in Adobe Illustrator worden geopend.

Afbeeldingen worden lokaal op de machine verwerkt. De editor werkt op een preview van maximaal 1600 pixels aan de langste zijde en tekent bij penseelstreken alleen het gewijzigde gebied opnieuw. De aangepaste selectie wordt op de originele afbeelding toegepast. Zware API-verwerking wordt per app-instantie tot één taak tegelijk beperkt; een tweede gelijktijdige taak krijgt een melding om het opnieuw te proberen. De achtergrondverwijderaar gebruikt de helft van de logische CPU-threads, met een minimum van twee en een maximum van zes.

Voor conversiebatches geldt een maximum van 20 bestanden, 20 MB per bestand, 80 MB totaal en 80 megapixels totaal. Verwerking accepteert uploads tot 20 MB per afbeelding; afbeeldingen groter dan 32 megapixels worden geweigerd. Raster-upscaling is begrensd op 60 megapixels uitvoer.

- Foto-oriëntatie uit EXIF wordt genormaliseerd; gedraaide modeluitvoer wordt teruggezet naar de oriëntatie van het origineel.
