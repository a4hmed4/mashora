from drf_spectacular.generators import SchemaGenerator


def test_mobile_api_paths_are_present_with_expected_methods():
    schema = SchemaGenerator().get_schema(public=True)
    expected = {
        "/api/v1/auth/otp/request": {"post"},
        "/api/v1/auth/otp/verify": {"post"},
        "/api/v1/auth/refresh": {"post"},
        "/api/v1/auth/logout": {"post"},
        "/api/v1/me": {"get", "patch"},
        "/api/v1/devices": {"post"},
        "/api/v1/notifications": {"get"},
        "/api/v1/consultations": {"post"},
        "/api/v1/consultations/mine": {"get"},
        "/api/v1/consultations/{id}": {"get"},
        "/api/v1/consultations/{id}/cancel": {"post"},
        "/api/v1/consultations/{id}/complete": {"post"},
        "/api/v1/consultations/{id}/rating": {"post"},
        "/api/v1/consultations/{id}/messages": {"get", "post"},
        "/api/v1/consultations/{id}/payment-status": {"get"},
        "/api/v1/consultations/{id}/payments": {"post"},
        "/api/v1/lawyer/feed": {"get"},
        "/api/v1/lawyer/consultations/{id}/accept": {"post"},
        "/api/v1/lawyer/consultations/mine": {"get"},
        "/api/v1/uploads/presign": {"post"},
        "/api/v1/uploads/{id}/confirm": {"post"},
        "/api/v1/uploads/{id}/download": {"get"},
        "/api/v1/webhooks/payments": {"post"},
        "/api/v1/dev/mock-pay/{ref}": {"post"},
        "/api/v1/admin/consultations": {"get"},
        "/api/v1/admin/lawyers": {"get", "post", "patch"},
        "/api/v1/admin/lawyers/{id}": {"patch"},
        "/api/v1/admin/transactions": {"get"},
        "/api/v1/admin/payments/{id}/refund": {"post"},
        "/api/v1/admin/stats": {"get"},
    }
    assert set(schema["paths"]) >= set(expected)
    http_methods = {"get", "post", "patch", "put", "delete"}
    for path, methods in expected.items():
        actual_methods = {method for method in schema["paths"][path] if method in http_methods}
        assert actual_methods == methods


def test_named_enums_match_the_contract():
    schemas = SchemaGenerator().get_schema(public=True)["components"]["schemas"]
    assert schemas["SpecialtyEnum"]["enum"] == [
        "CRIMINAL",
        "CIVIL",
        "FAMILY",
        "COMMERCIAL",
        "REAL_ESTATE",
        "LABOR",
    ]
    assert schemas["StatusD21Enum"]["enum"] == [
        "AVAILABLE",
        "LOCKED",
        "AWAITING_PAYMENT",
        "ACTIVE",
        "COMPLETED",
        "EXPIRED",
        "CANCELLED",
    ]
    assert schemas["MethodEnum"]["enum"] == ["CARD", "WALLET", "FAWRY"]
    assert schemas["PaymentStatusEnum"]["enum"] == ["PENDING", "PAID", "FAILED", "REFUNDED"]


def test_security_pagination_path_types_and_camel_case_schema():
    schema = SchemaGenerator().get_schema(public=True)
    assert schema["components"]["securitySchemes"]["jwtAuth"] == {
        "type": "http",
        "scheme": "bearer",
        "bearerFormat": "JWT",
    }
    consultation = schema["paths"]["/api/v1/consultations"]["post"]
    assert {"jwtAuth"} == set(consultation["security"][0])
    assert {
        p["name"] for p in schema["paths"]["/api/v1/consultations/mine"]["get"]["parameters"]
    } >= {
        "cursor",
        "page_size",
        "status",
    }
    create_ref = consultation["requestBody"]["content"]["application/json"]["schema"]["$ref"]
    create_schema = schema["components"]["schemas"][create_ref.rsplit("/", 1)[1]]
    assert set(create_schema["properties"]) == {
        "specialty",
        "title",
        "description",
        "attachmentIds",
    }
    accept = schema["paths"]["/api/v1/lawyer/consultations/{id}/accept"]["post"]
    id_parameter = next(p for p in accept["parameters"] if p["name"] == "id")
    assert id_parameter["schema"]["format"] == "uuid"
    upload = schema["paths"]["/api/v1/uploads/{id}/confirm"]["post"]
    upload_id = next(p for p in upload["parameters"] if p["name"] == "id")
    assert upload_id["schema"]["type"] == "integer"
    payment = schema["paths"]["/api/v1/consultations/{id}/payments"]["post"]
    payment_ref = payment["requestBody"]["content"]["application/json"]["schema"]["$ref"]
    payment_schema = schema["components"]["schemas"][payment_ref.rsplit("/", 1)[1]]
    assert payment_schema["properties"]["method"]["$ref"].endswith("/MethodEnum")
