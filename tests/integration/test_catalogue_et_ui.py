"""Tests d'intégration des routes qui alimentent l'interface web.

- GET /gpus et GET /utilisateurs : menus déroulants de la maquette 1.
- /ui : l'interface est bien servie par l'API (même origine, donc pas de CORS).

Les données attendues sont celles de la fixture `donnees` (tests/conftest.py) :
3 utilisateurs et 1 GPU, recréés avant chaque test.
"""


def test_lister_gpus(client):
    r = client.get("/gpus")

    assert r.status_code == 200
    assert r.json() == [{"id": 1, "nom": "GPU-0"}]


def test_lister_utilisateurs(client):
    r = client.get("/utilisateurs")

    assert r.status_code == 200
    assert r.json() == [
        {"id": 1, "nom": "Elabed", "role": "USER"},
        {"id": 2, "nom": "Mariem", "role": "USER"},
        {"id": 3, "nom": "Admin", "role": "ADMIN"},
    ]


def test_ui_est_servie(client):
    """L'interface statique répond sous /ui (html=True sert index.html)."""
    r = client.get("/ui/")

    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/html")
    assert "gpu" in r.text.lower()


def test_ui_sert_ses_ressources(client):
    for chemin in ("/ui/styles.css", "/ui/app.js"):
        r = client.get(chemin)
        assert r.status_code == 200, chemin
