"""
auth_service.py
---------------
Checks Supabase access tokens and loads the user's profile.
Sign-up, login and password reset happen between the frontend and Supabase Auth.
"""

import os
from typing import Optional

import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session as DBSession

from app.database import get_db
from app.models.profile import Profile

load_dotenv()

ISSUER = f"{os.environ['SUPABASE_URL']}/auth/v1"

# Public signing keys of the project. An unknown key id triggers a new download.
_jwks = jwt.PyJWKClient(f"{ISSUER}/.well-known/jwks.json", lifespan=24 * 3600)

bearer_scheme = HTTPBearer(auto_error=False)


def verify_access_token(token: str) -> dict:
    """Return the token's claims, or raise 401."""
    try:
        key = _jwks.get_signing_key_from_jwt(token)
        return jwt.decode(
            token, key,
            algorithms = ["ES256"],
            audience   = "authenticated",
            issuer     = ISSUER,
            options    = {"require": ["exp", "sub"]},
        )
    except jwt.PyJWKClientConnectionError:
        raise   # Supabase is unreachable: the token may be fine
    except (jwt.InvalidTokenError, jwt.PyJWKClientError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access token",
            headers={"WWW-Authenticate": "Bearer"},
        )


# ── FastAPI dependencies ───────────────────────────────────────────────────
def get_current_user(
    request:     Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db:          DBSession = Depends(get_db),
) -> Profile:
    if not credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )

    claims  = verify_access_token(credentials.credentials)
    profile = db.query(Profile).filter(Profile.id == claims["sub"]).first()
    if not profile:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    request.state.user_id = profile.id   # read by the activity log
    return profile


def require_admin(user: Profile = Depends(get_current_user)) -> Profile:
    if not user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return user
