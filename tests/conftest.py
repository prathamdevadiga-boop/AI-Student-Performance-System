import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import app.main as main_module
from app.db.session import Base, get_db
from app.models import Student, Subject


@pytest.fixture
def client(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    testing_session = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    def override_db():
        db = testing_session()
        try:
            yield db
        finally:
            db.close()

    with testing_session() as db:
        db.add(Student(usn="4AD23CS001", full_name="Demo Student", email="student@example.edu", semester=5))
        db.flush()
        db.add(Subject(code="CS501", name="Machine Learning", semester=5))
        db.commit()

    main_module.app.dependency_overrides[get_db] = override_db
    monkeypatch.setattr(main_module, "engine", engine)
    with TestClient(main_module.app) as test_client:
        yield test_client
    main_module.app.dependency_overrides.clear()
    Base.metadata.drop_all(engine)
    engine.dispose()
