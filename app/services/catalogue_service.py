"""Lecture du catalogue (GPU et utilisateurs).

Ce service ne porte aucune règle métier : il existe pour que le contrôleur
n'appelle jamais directement le repository, comme le prévoit l'architecture
en trois couches.
"""

from app.models import Gpu, Utilisateur
from app.repositories.catalogue_repository import CatalogueRepository


class CatalogueService:
    def __init__(self, repository: CatalogueRepository):
        self._repository = repository

    def lister_gpus(self) -> list[Gpu]:
        return self._repository.lister_gpus()

    def lister_utilisateurs(self) -> list[Utilisateur]:
        return self._repository.lister_utilisateurs()
