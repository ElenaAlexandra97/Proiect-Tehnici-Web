const express = require("express");
const fs = require("fs");
const path = require("path");
const sass = require("sass");
const sharp = require("sharp");
const pool = require("./config/db");

const obGlobal = {
    obErori: null,
    obGalerie: null,
    folderScss: path.join(__dirname, "resurse", "scss"),
    folderCss: path.join(__dirname, "resurse", "css")
};

const server = express();

console.log("__dirname:", __dirname);
console.log("__filename:", __filename);
console.log("process.cwd():", process.cwd());

// Configurare EJS
server.set("view engine", "ejs");
server.set("views", path.join(__dirname, "views"));

// Verificarea lungimii URL-ului
server.use(function (req, res, next) {
    if (req.originalUrl.length > 2048) {
        return afisareEroare(res, 414);
    }

    next();
});

// Verificarea metodelor HTTP permise
server.use(function (req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") {
        res.set("Allow", "GET, HEAD");
        return afisareEroare(res, 405);
    }

    next();
});

// Interzicerea accesului direct la fisierele EJS
server.use(function (req, res, next) {
    if (/\.ejs$/i.test(req.path)) {
        return afisareEroare(res, 400);
    }

    next();
});

// Interzicerea accesului la directoarele din resurse
server.use("/resurse", function (req, res, next) {
    const cale = path.join(__dirname, "resurse", req.path);

    if (fs.existsSync(cale) && fs.statSync(cale).isDirectory()) {
        return afisareEroare(res, 403);
    }

    next();
});

// Configurarea resurselor statice
server.use(
    "/resurse",
    express.static(path.join(__dirname, "resurse"))
);

// Preluarea categoriilor produselor din ENUM-ul PostgreSQL
server.use(async function (req, res, next) {
    try {
        const rezultat = await pool.query(`
            SELECT e.enumlabel AS categorie
            FROM pg_type t
            JOIN pg_enum e ON t.oid = e.enumtypid
            WHERE t.typname = $1
            ORDER BY e.enumsortorder
        `, ["categorie_produs"]);

        res.locals.categoriiProduse = rezultat.rows.map(
            function (rand) {
                return rand.categorie;
            }
        );

    } catch (eroare) {
        console.error("[EROARE CATEGORII]", eroare);
        res.locals.categoriiProduse = [];
    }

    next();
});

// Verificarea fisierului JSON de erori
function verificaErori() {
    const caleFisier = path.join(__dirname, "erori.json");

    // Verificarea existentei fisierului
    if (!fs.existsSync(caleFisier)) {
        console.error(
            `[EROARE CONFIGURARE] Fisierul erori.json nu exista la calea "${caleFisier}". Creati sau restaurati fisierul.`
        );

        process.exit(1);
    }

    const continut = fs.readFileSync(caleFisier, "utf-8");
    let dateErori;

    // Verificarea sintaxei JSON
    try {
        dateErori = JSON.parse(continut);
    } catch (eroare) {
        console.error(
            `[EROARE CONFIGURARE] Fisierul erori.json are o sintaxa invalida: ${eroare.message}`
        );

        process.exit(1);
    }

    let configuratieValida = true;

    // Verificarea proprietatilor obligatorii
    const proprietatiObligatorii = [
        "info_erori",
        "cale_baza",
        "eroare_default"
    ];

    for (let proprietate of proprietatiObligatorii) {
        if (!Object.hasOwn(dateErori, proprietate)) {
            console.error(
                `[EROARE CONFIGURARE] Lipseste proprietatea obligatorie "${proprietate}" din fisierul erori.json. Adaugati aceasta proprietate.`
            );

            configuratieValida = false;
        }
    }

    // Verificarea proprietatilor erorii default
    if (dateErori.eroare_default &&
        typeof dateErori.eroare_default === "object") {

        const proprietatiDefault = [
            "titlu",
            "text",
            "imagine"
        ];

        for (let proprietate of proprietatiDefault) {
            if (!Object.hasOwn(dateErori.eroare_default, proprietate)) {
                console.error(
                    `[EROARE CONFIGURARE] Lipseste proprietatea "${proprietate}" din obiectul "eroare_default". Adaugati proprietatea in erori.json.`
                );

                configuratieValida = false;
            }
        }
    }

    // Verificarea existentei folderului cu imagini
    if (typeof dateErori.cale_baza === "string") {
        const caleFolder = path.join(
            __dirname,
            dateErori.cale_baza
        );

        if (!fs.existsSync(caleFolder) ||
            !fs.statSync(caleFolder).isDirectory()) {

            console.error(
                `[EROARE CONFIGURARE] Folderul imaginilor pentru erori nu exista sau nu este un director valid: "${caleFolder}". Verificati proprietatea "cale_baza" din erori.json.`
            );

            configuratieValida = false;
        }
    }

    // Verificarea existentei imaginilor pentru erori
    if (typeof dateErori.cale_baza === "string") {
        const toateErorile = [
            dateErori.eroare_default,
            ...(Array.isArray(dateErori.info_erori)
                ? dateErori.info_erori : [])
        ];

        for (let eroare of toateErorile) {
            if (eroare && typeof eroare.imagine === "string") {
                const caleImagine = path.join(
                    __dirname,
                    dateErori.cale_baza,
                    eroare.imagine
                );

                if (!fs.existsSync(caleImagine) ||
                    !fs.statSync(caleImagine).isFile()) {

                    console.error(
                        `[EROARE CONFIGURARE] Imaginea "${eroare.imagine}" asociata erorii "${eroare.identificator ?? "default"}" nu exista sau nu este un fisier valid. Calea verificata: "${caleImagine}". Verificati fisierul erori.json si directorul de imagini.`
                    );

                    configuratieValida = false;
                }
            }
        }
    }

    // Verificarea proprietatilor duplicate direct in textul JSON
    const tokenuri = continut.match(
        /"(?:\\.|[^"\\])*"\s*:|"(?:\\.|[^"\\])*"|[{}\[\]]/g
    ) || [];

    const stiva = [];

    for (const token of tokenuri) {
        if (token === "{") {
            stiva.push(new Set());
        } else if (token === "[") {
            stiva.push(null);
        } else if (token === "}" || token === "]") {
            stiva.pop();
        } else if (token.endsWith(":")) {
            const proprietate = JSON.parse(
                token.slice(0, -1).trim()
            );

            const obiectCurent = stiva[stiva.length - 1];

            if (obiectCurent instanceof Set) {
                if (obiectCurent.has(proprietate)) {
                    console.error(
                        `[EROARE CONFIGURARE] Proprietatea "${proprietate}" apare de mai multe ori in acelasi obiect din fisierul erori.json. Eliminati proprietatea duplicata.`
                    );

                    configuratieValida = false;
                }

                obiectCurent.add(proprietate);
            }
        }
    }

    // Verificarea identificatorilor duplicati
    if (Array.isArray(dateErori.info_erori)) {
        const grupuriErori = new Map();

        for (const eroare of dateErori.info_erori) {
            const identificator = eroare.identificator;

            if (!grupuriErori.has(identificator)) {
                grupuriErori.set(identificator, []);
            }

            grupuriErori.get(identificator).push(eroare);
        }

        for (const [identificator, erori] of grupuriErori) {
            if (erori.length > 1) {
                console.error(
                    `[EROARE CONFIGURARE] Identificatorul ${identificator} apare de ${erori.length} ori in vectorul info_erori.`
                );

                for (const eroare of erori) {
                    const { identificator, ...proprietati } = eroare;

                    console.error(
                        JSON.stringify(proprietati, null, 4)
                    );
                }

                configuratieValida = false;
            }
        }
    }

    if (!configuratieValida) {
        console.error(
            "[EROARE CONFIGURARE] Remediati problemele din erori.json inainte de pornirea serverului."
        );

        process.exit(1);
    }
}

// Initializarea obiectului global de erori
function initErori() {
    const continut = fs.readFileSync(
        path.join(__dirname, "erori.json"),
        "utf-8"
    );

    obGlobal.obErori = JSON.parse(continut);

    const caleBaza = obGlobal.obErori.cale_baza;

    obGlobal.obErori.eroare_default.imagine =
        path.posix.join(
            caleBaza,
            obGlobal.obErori.eroare_default.imagine
        );

    for (let eroare of obGlobal.obErori.info_erori) {
        eroare.imagine = path.posix.join(
            caleBaza,
            eroare.imagine
        );
    }
}

// Verificarea si initializarea erorilor
verificaErori();
initErori();

function initGalerie() {
    const continut = fs.readFileSync(
        path.join(__dirname, "galerie.json"),
        "utf-8"
    );

    obGlobal.obGalerie = JSON.parse(continut);
}

function verificaGalerie() {
    const folderGalerie = path.join(
        __dirname,
        obGlobal.obGalerie.cale_galerie
    );

    if (!fs.existsSync(folderGalerie) ||
        !fs.statSync(folderGalerie).isDirectory()) {

        console.error(
            `[EROARE GALERIE] Directorul galeriei nu exista sau nu este un director valid: ${folderGalerie}`
        );

        return;
    }

    for (const imagine of obGlobal.obGalerie.imagini) {
        const caleImagine = path.join(
            folderGalerie,
            imagine.cale_imagine
        );

        if (!fs.existsSync(caleImagine) ||
            !fs.statSync(caleImagine).isFile()) {

            console.error(
                `[EROARE GALERIE] Fisierul "${imagine.cale_imagine}" nu exista sau nu este un fisier valid. Calea verificata: ${caleImagine}`
            );
        }
    }
}

initGalerie();
verificaGalerie();


function obtineImaginiGalerie() {
    const dataCurenta = new Date();

    const minute = dataCurenta.getMinutes();

    const sfertOra = Math.floor(minute / 15) + 1;

    const imaginiSelectate = obGlobal.obGalerie.imagini
        .filter(function (imagine) {
            return Number(imagine.sfert_ora) === sfertOra;
        })
        .slice(0, 10);

    return imaginiSelectate;
}
console.log("Total imagini JSON:", obGlobal.obGalerie.imagini.length);

console.log("Imagini selectate:", obtineImaginiGalerie().length);

console.log(obtineImaginiGalerie().map(img => img.cale_imagine));

async function genereazaImaginiResponsive(imagini) {
    const folderGalerie = path.join(
        __dirname,
        obGlobal.obGalerie.cale_galerie
    );

    const folderMediu = path.join(folderGalerie, "mediu");
    const folderMic = path.join(folderGalerie, "mic");

    fs.mkdirSync(folderMediu, { recursive: true });
    fs.mkdirSync(folderMic, { recursive: true });

    for (const imagine of imagini) {
        const caleOriginala = path.join(
            folderGalerie, imagine.cale_imagine
        );

        const caleMedie = path.join(
            folderMediu, imagine.cale_imagine
        );

        const caleMica = path.join(
            folderMic, imagine.cale_imagine
        );

        if (!fs.existsSync(caleMedie)) {
            await sharp(caleOriginala)
                .resize(360, 240)
                .toFile(caleMedie);

            console.log("[GALERIE] Imagine medie generata:", caleMedie);
        }

        if (!fs.existsSync(caleMica)) {
            await sharp(caleOriginala)
                .resize(240, 160)
                .toFile(caleMica);

            console.log("[GALERIE] Imagine mica generata:", caleMica);
        }
    }
}

// Functie generala pentru afisarea erorilor
function afisareEroare(res, identificator, titlu, text, imagine) {
    const eroare = obGlobal.obErori.info_erori.find(
        function (element) {
            return element.identificator === identificator;
        }
    );

    const dateEroare = eroare || obGlobal.obErori.eroare_default;

    const codStatus = eroare
        ? (eroare.status ? eroare.identificator : 200)
        : 500;

    res.status(codStatus).render("pagini/eroare", {
        titlu: titlu ?? dateEroare.titlu,
        text: text ?? dateEroare.text,
        imagine: imagine ?? dateEroare.imagine
    });
}

// Rutele paginii principale
server.get(["/", "/index", "/home"], async function (req, res) {
    try {
        const imagini = obtineImaginiGalerie();

        await genereazaImaginiResponsive(imagini);

        res.render("pagini/index", {
            imaginiGalerie: imagini,
            caleGalerie: obGlobal.obGalerie.cale_galerie
        });

    } catch (eroare) {
        console.error("[EROARE GALERIE]", eroare);
        afisareEroare(res);
    }
});

server.get("/galerie", async function (req, res) {
    try {
        const imagini = obtineImaginiGalerie();

        await genereazaImaginiResponsive(imagini);

        res.render("pagini/galerie", {
            imaginiGalerie: imagini,
            caleGalerie: obGlobal.obGalerie.cale_galerie
        });

    } catch (eroare) {
        console.error("[EROARE GALERIE]", eroare);
        afisareEroare(res);
    }
});

server.get("/produse", async function (req, res) {
    try {
        const categorie = req.query.categorie;
        const categorii = res.locals.categoriiProduse;

        let rezultat;

        if (categorie) {
            // Verificam daca categoria exista in ENUM-ul PostgreSQL
            if (!categorii.includes(categorie)) {
                return afisareEroare(res, 404);
            }

            rezultat = await pool.query(
                "SELECT * FROM produse WHERE categorie = $1 ORDER BY id",
                [categorie]
            );
        } else {
            // Afisam toate produsele
            rezultat = await pool.query(
                "SELECT * FROM produse ORDER BY id"
            );
        }

        const optiuniFiltre = await pool.query(`
            SELECT
                MIN(pret) AS pret_minim,
                MAX(pret) AS pret_maxim,
                MAX(CHAR_LENGTH(nume)) AS lungime_maxima_nume,
                MAX(durata_ore) AS durata_maxima,
                COUNT(*) FILTER (WHERE certificare = TRUE) AS numar_cursuri_certificate,
                MAX(CHAR_LENGTH(descriere)) AS lungime_maxima_descriere,
                (
                    SELECT nume
                    FROM produse
                    ORDER BY id
                    LIMIT 1
                ) AS exemplu_nume,
                ARRAY(
                    SELECT DISTINCT durata_ore
                    FROM produse
                    ORDER BY durata_ore
                ) AS durate,
                ARRAY(
                    SELECT DISTINCT format::text
                    FROM produse
                    ORDER BY format::text
                ) AS formate,
                ARRAY(
                    SELECT DISTINCT nivel::text
                    FROM produse
                    ORDER BY nivel::text
                ) AS niveluri,
                ARRAY(
                    SELECT instrument
                    FROM (
                        SELECT DISTINCT BTRIM(element) AS instrument
                        FROM produse
                        CROSS JOIN LATERAL UNNEST(
                            STRING_TO_ARRAY(produse.instrumente, ',')
                        ) AS element
                    ) AS lista_instrumente
                    ORDER BY instrument
                ) AS instrumente
            FROM produse
        `);

        res.render("pagini/produse", {
            produse: rezultat.rows,
            optiuniFiltre: optiuniFiltre.rows[0]
        });
    } catch (eroare) {
        console.error("[EROARE PRODUSE]", eroare);
        afisareEroare(res);
    }
});

// Ruta pentru favicon
server.get("/favicon.ico", function (req, res) {
    res.sendFile(
        path.join(__dirname, "resurse", "ico", "favicon.ico")
    );
});

server.get("/produs/:id", async function (req, res) {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return afisareEroare(res, 404);
        }

        const rezultat = await pool.query(
            "SELECT * FROM produse WHERE id = $1",
            [id]
        );

        if (rezultat.rows.length === 0) {
            return afisareEroare(res, 404);
        }

        res.render("pagini/produs", {
            produs: rezultat.rows[0]
        });

    } catch (eroare) {
        console.error("[EROARE DETALII PRODUS]", eroare);
        afisareEroare(res);
    }
});

// Ruta generala pentru randarea paginilor
server.get("/*pagina", function (req, res) {
    const pagina = req.params.pagina.join("/");

    if (!/^[\p{L}\p{N}_-]+$/u.test(pagina)) {
        return afisareEroare(res, 404);
    }

    res.render(
        path.join("pagini", pagina),
        function (eroare, rezultatRandare) {
            if (eroare) {
                if (eroare.message.startsWith("Failed to lookup view")) {
                    afisareEroare(res, 404);
                } else {
                    console.error(eroare);
                    afisareEroare(res);
                }
            } else {
                res.send(rezultatRandare);
            }
        }
    );
});

function compileazaScss(caleScss, caleCss) {

    // Construirea caii absolute pentru fisierul SCSS
    if (!path.isAbsolute(caleScss)) {
        caleScss = path.join(obGlobal.folderScss, caleScss);
    }

    // Generarea automata a numelui fisierului CSS
    if (!caleCss) {
        const numeFisier = path.basename(caleScss, ".scss");
        caleCss = path.join(obGlobal.folderCss, numeFisier + ".css");
    }

    // Construirea caii absolute pentru fisierul CSS
    if (!path.isAbsolute(caleCss)) {
        caleCss = path.join(obGlobal.folderCss, caleCss);
    }

    // Salvarea fisierului CSS in backup
    if (fs.existsSync(caleCss)) {
        try {
            const folderBackup = path.join(
                __dirname, "backup", "resurse", "css"
            );

            fs.mkdirSync(folderBackup, { recursive: true });

            const numeFisier = path.basename(caleCss, ".css");
            const timestamp = Date.now();

            const caleBackup = path.join(
                folderBackup,
                `${numeFisier}_${timestamp}.css`
            );

            fs.copyFileSync(caleCss, caleBackup);

            console.log(`[BACKUP] Fisier salvat: ${caleBackup}`);

        } catch (eroare) {
            console.error(
                `[EROARE BACKUP] Copierea fisierului "${caleCss}" a esuat: ${eroare.message}`
            );

            return;
        }
    }

    // Compilarea fisierului SCSS
    try {
        const rezultat = sass.compile(caleScss, {
            silenceDeprecations: ["import"]
        });

        fs.writeFileSync(caleCss, rezultat.css);

        console.log(`[SCSS] Compilare reusita: ${caleScss} -> ${caleCss}`);

    } catch (eroare) {
        console.error(
            `[EROARE SCSS] Compilarea fisierului "${caleScss}" a esuat: ${eroare.message}`
        );
    }
}

// Crearea automata a folderelor aplicatiei
const vect_foldere = [
    "temp",
    "logs",
    "backup",
    "fisiere_uploadate"
];

for (let folder of vect_foldere) {
    const caleFolder = path.join(__dirname, folder);

    if (!fs.existsSync(caleFolder)) {
        fs.mkdirSync(caleFolder);
    }
}

// Compilarea initiala a fisierelor SCSS
const fisiereScss = fs.readdirSync(obGlobal.folderScss);

for (const fisier of fisiereScss) {
    if (path.extname(fisier) === ".scss") {
        compileazaScss(fisier);
    }
}

// Monitorizarea modificarilor fisierelor SCSS
fs.watch(obGlobal.folderScss, function (eveniment, fisier) {
    if (fisier && path.extname(fisier) === ".scss") {
        const caleScss = path.join(obGlobal.folderScss, fisier);

        if (fs.existsSync(caleScss) && fs.statSync(caleScss).isFile()) {
            console.log(`[SCSS] Modificare detectata: ${fisier}`);

            compileazaScss(caleScss);
        }
    }
});

// Pornirea serverului
const port = 8080;

server.listen(port, function () {
    console.log("Serverul ruleaza pe portul " + port);
});
