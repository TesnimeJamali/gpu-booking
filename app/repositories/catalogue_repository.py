"""Accès aux données du catalogue : GPU et utilisateurs (SQL uniquement).

Lectures simples destinées à l'interface web : aucune règle métier ici,
et aucune erreur PostgreSQL à traduire (pas d'écriture).
"""

from app.db import get_connection
from app.models import Gpu, Utilisateur


class CatalogueRepository:
    def lister_gpus(self) -> list[Gpu]:
        """Renvoie tous les GPU, triés par identifiant."""
        with get_connection() as conn:
            lignes = conn.execute("SELECT id, nom FROM gpu ORDER BY id").fetchall()
        return [Gpu(**ligne) for ligne in lignes]

    def lister_utilisateurs(self) -> list[Utilisateur]:
        """Renvoie tous les utilisateurs, triés par identifiant."""
        with get_connection() as conn:
            lignes = conn.execute(
                "SELECT id, nom, role FROM app_user ORDER BY id"
            ).fetchall()
        return [Utilisateur(**ligne) for ligne in lignes]
