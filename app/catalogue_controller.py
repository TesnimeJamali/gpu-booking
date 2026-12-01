"""Contrôleur : routes de lecture du catalogue (GPU et utilisateurs).

Ces deux routes servent l'interface web (`ui/`) : menu déroulant des GPU et
sélecteur d'utilisateur. Elles sont dans un fichier séparé de
`app/controller.py` (routes des réservations) pour rester faciles à relire.
Comme tout contrôleur du projet : ni règle métier, ni SQL.
"""

from dataclasses import asdict

from fastapi import APIRouter, Depends

from app.repositories.catalogue_repository import CatalogueRepository
from app.schemas import GpuOut, UtilisateurOut
from app.services.catalogue_service import CatalogueService

router = APIRouter()


def get_catalogue_service() -> CatalogueService:
    return CatalogueService(CatalogueRepository())


@router.get("/gpus", response_model=list[GpuOut])
def lister_gpus(
    service: CatalogueService = Depends(get_catalogue_service),
) -> list[GpuOut]:
    return [GpuOut(**asdict(gpu)) for gpu in service.lister_gpus()]


@router.get("/utilisateurs", response_model=list[UtilisateurOut])
def lister_utilisateurs(
    service: CatalogueService = Depends(get_catalogue_service),
) -> list[UtilisateurOut]:
    return [
        UtilisateurOut(**asdict(utilisateur))
        for utilisateur in service.lister_utilisateurs()
    ]
