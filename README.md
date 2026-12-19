# PBG - lokale fotowerkplaats

Een lokale dashboard-app om foto's te bewerken en converteren. De backend en frontend zijn gescheiden:

- `backend/`: Python, FastAPI en rembg voor lokale beeldverwerking.
- `frontend/`: React, TypeScript en Vite voor het dashboard.

De originele foto's worden niet opgeslagen. De eerste achtergrondverwijdering of smart-select kan langer duren: rembg downloadt dan eenmalig het model `u2net`. Daarna kan de app lokaal en offline werken.

## Benodigdheden

- Python 3.12 of hoger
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
npm install
npm run dev
```

Open de lokale URL die Vite toont (standaard <http://localhost:5173>). De frontend stuurt afbeeldingen naar de backend op `127.0.0.1:8000`.

## Werkruimtes

### PromoCie / Influencie

- **Achtergrond verwijderen:** batchverwerking en transparante PNG-resultaten. Klik op een resultaat om de selectie met een herstel- of verwijderpenseel aan te passen.
- **Smart-select:** trek een kader rond het onderwerp. Het lokale `u2net`-model maakt de eerste selectie; verfijn het transparante resultaat daarna met de penseeleditor.
- **Zwart-wit:** zet foto's om naar grijstinten.
- **Converteren:** converteer HEIC/HEIF, JPEG, PNG en WebP naar PNG, JPG of PDF. PDF's kunnen worden gecombineerd of als losse PDF's in een ZIP worden gedownload.

### DressCie

- **Logo's upscalen:** verwerk één afbeelding naar TIFF of JPG. Kies de fysieke afdrukbreedte; de export wordt op 300 DPI berekend en behoudt de verhoudingen. Lanczos is de snelle standaard. Optioneel kan Real-ESRGAN ×4 worden gebruikt; de eerste keer downloadt de app een geverifieerd Windows/Vulkan-pakket van circa 45 MB. AI-upscaling vraagt een Vulkan-geschikte GPU, is begrensd op 8 megapixels invoer en vergroot maximaal 4×.
- **Vector converter:** traceer één afbeelding in volle kleur naar echte SVG-, PDF- of EPS-paden. Vectoren schalen zonder DPI-verlies; kleurvlakken en kleine details kunnen bij het traceren worden vereenvoudigd, dus controleer het bestand voor drukwerk. SVG, EPS en PDF kunnen in Adobe Illustrator worden geopend.

Afbeeldingen worden lokaal op de machine verwerkt. De editor werkt op een preview van maximaal 1600 pixels aan de langste zijde en tekent bij penseelstreken alleen het gewijzigde gebied opnieuw. De aangepaste selectie wordt op de originele afbeelding toegepast.

Voor conversiebatches geldt een maximum van 20 bestanden, 20 MB per bestand, 100 MB totaal en 100 megapixels totaal. Achtergrondverwijdering accepteert uploads tot 20 MB per afbeelding; afbeeldingen groter dan 40 megapixels worden geweigerd.

- Foto-oriëntatie uit EXIF wordt genormaliseerd; gedraaide modeluitvoer wordt teruggezet naar de oriëntatie van het origineel.
