# Madlog
Maddagbog i gram og ml med kalorier og næring, for to personer med login. Demo: tilføj `?demo` til adressen.

- Efter hver ændring: `npm run stamp` (nyt versionsnummer på filernes adresser), derefter `npm test`
- Database: `supabase/schema.sql`, derefter `supabase/barcodes.sql` og `supabase/barcode-queue.sql`
- Stregkoder: egen database, så Open Food Facts, så Claude med websøgning. Det sidste klarer et program på Christians PC (`worker/`, sættes op med `worker/install.ps1`) over hans eget abonnement og kun for hans egne scanninger
- Madliste: `tools/build-foods.py` bygger `data/foods.json`

Næringsdata: © Fødevaredata (frida.fooddata.dk), version 5.5, november 2025, DTU Fødevareinstituttet, [doi.org/10.11583/DTU.29500682](https://doi.org/10.11583/DTU.29500682), CC BY 4.0. Udvalgte næringsstoffer, afrundet; drikke er omregnet til pr. 100 ml med massefylden.
Færdige retter og tilberedt mad: [Matvaretabellen 2026](https://www.matvaretabellen.no), Mattilsynet, CC BY 4.0. Udvalg, navne oversat til dansk.
Hvad der vises øverst ved søgning: `tools/common.txt`.
Rema 1000: varelisten bag shop.rema1000.dk, hentet 28. december 2026. `python -I tools/build-rema.py` henter den igen til `data/rema.json`.
Bogø Sandwich: anslået. `tools/bogo.txt` har ingredienserne fra bogoesandwich.dk og vores egne skøn over mængderne, `tools/build-bogo.py` regner `data/bogo.json`. Kør den efter `build-rema.py`.
Andre butiksvarer: [Open Food Facts](https://world.openfoodfacts.org), ODbL.
