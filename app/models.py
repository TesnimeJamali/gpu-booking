"""Entités du domaine (reservation, gpu, utilisateur)"""

from dataclasses import dataclass
from datetime import datetime


@dataclass
class Reservation:
    id: int
    user_id: int
    gpu_id: int
    start: datetime
    end: datetime
    status: str


@dataclass
class Gpu:
    id: int
    nom: str


@dataclass
class Utilisateur:
    id: int
    nom: str
    role: str