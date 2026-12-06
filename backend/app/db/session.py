import logging
from collections.abc import AsyncGenerator, AsyncIterator
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, Request
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.exceptions.base import DatabaseConnectionError, DatabaseError, ServiceError

logger = logging.getLogger(__name__)


async def get_db_session(request: Request) -> AsyncGenerator[AsyncSession]:
    """One transaction per request: commits after the route returns, translates driver errors."""
    session: AsyncSession = request.app.state.session_factory()
    try:
        yield session
        await session.commit()
    except OperationalError as e:
        await session.rollback()
        logger.exception("database_operational_error")
        raise DatabaseConnectionError("Database connection or operational error") from e
    except DBAPIError as e:
        await session.rollback()
        logger.exception("database_api_error")
        raise DatabaseError("Database API error") from e
    except (ServiceError, RequestValidationError):
        await session.rollback()
        raise
    except Exception:
        await session.rollback()
        logger.exception("database_session_error")
        raise
    finally:
        await session.close()


# scope="function": the commit runs before the response is sent, so a 200 never hides a failed commit.
DbSession = Annotated[AsyncSession, Depends(get_db_session, scope="function")]


@asynccontextmanager
async def transaction(session_factory: async_sessionmaker[AsyncSession]) -> AsyncIterator[AsyncSession]:
    """For background tasks (no request): commits on exit, rolls back on error."""
    async with session_factory() as session, session.begin():
        yield session
