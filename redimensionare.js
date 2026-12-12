const sharp = require("sharp");
const fs = require("fs");
const path = require("path");

const folderGalerie = path.join(
    __dirname, "resurse", "image", "galerie"
);

const folderDestinatie = path.join(folderGalerie, "procesate");

fs.mkdirSync(folderDestinatie, { recursive: true });

async function redimensioneazaImagini() {
    const fisiere = fs.readdirSync(folderGalerie);

    for (const fisier of fisiere) {
        if (/\.(jpg|jpeg|png|webp)$/i.test(fisier)) {
            try {
                await sharp(path.join(folderGalerie, fisier))
                    .resize(480, 320, {
                        fit: "cover",
                        position: "centre"
                    })
                    .toFile(path.join(folderDestinatie, fisier));

                console.log("Imagine procesata: " + fisier);
            } catch (eroare) {
                console.error(
                    "Eroare la procesarea imaginii:",
                    fisier,
                    eroare.message
                );
            }
        }
    }
}

redimensioneazaImagini();