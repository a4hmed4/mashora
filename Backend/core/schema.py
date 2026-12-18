import re


def _camel_case(value: str) -> str:
    return re.sub(r"_([a-z])", lambda match: match.group(1).upper(), value)


def _camelize_properties(node):
    if isinstance(node, list):
        for item in node:
            _camelize_properties(item)
        return
    if not isinstance(node, dict):
        return

    properties = node.get("properties")
    if isinstance(properties, dict):
        renamed = {_camel_case(name): value for name, value in properties.items()}
        node["properties"] = renamed
        required = node.get("required")
        if isinstance(required, list):
            node["required"] = [_camel_case(name) for name in required]

    for value in node.values():
        _camelize_properties(value)


def camelize_schema(result, generator, request, public):
    """Match the JSON API's camelCase field contract in generated OpenAPI documents."""
    _camelize_properties(result.get("components", {}).get("schemas", {}))
    return result
