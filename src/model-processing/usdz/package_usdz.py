"""Packages a USD text layer into an AR Quick Look .usdz and validates it.

Called by the Node USDZ converter (python-usdz-converter.ts). Needs Pixar's
`usd-core` (see requirements.txt next to this file).

    package_usdz.py --probe
        Prints {"usdVersion": "...", "arkitChecker": bool} and exits 0 when usd-core is importable.

    package_usdz.py <layer.usda> <output.usdz>
        1. Converts the text layer to a binary crate (.usdc) next to it.
        2. Builds the package with UsdUtils.CreateNewARKitUsdzPackage, which
           writes the root layer first, stores every file uncompressed and
           aligns each one to 64 bytes.
        3. Runs the ARKit compliance checker on the result.
        Prints {"errors": [...], "warnings": [...], "failedChecks": [...]}.

Exit codes: 0 valid, 1 not compliant, 2 bad usage or packaging error,
3 usd-core missing.
"""

import json
import os
import sys
import warnings

# usd-core 26.x flags ComplianceChecker as deprecated on every call.
warnings.simplefilter("ignore", DeprecationWarning)

EXIT_OK = 0
EXIT_NOT_COMPLIANT = 1
EXIT_USAGE = 2
EXIT_USD_MISSING = 3

try:
    from pxr import Sdf, Usd, UsdUtils
except ImportError as import_error:
    print(json.dumps({"error": f"usd-core is not installed: {import_error}"}))
    sys.exit(EXIT_USD_MISSING)


def print_json(payload):
    print(json.dumps(payload))


def probe():
    print_json(
        {
            "usdVersion": ".".join(str(part) for part in Usd.GetVersion()),
            "arkitChecker": hasattr(UsdUtils, "ComplianceChecker"),
        }
    )
    return EXIT_OK


def convert_to_crate(layer_path):
    layer = Sdf.Layer.FindOrOpen(layer_path)
    if layer is None:
        raise RuntimeError(f"cannot open the USD layer {layer_path}")
    crate_path = os.path.splitext(layer_path)[0] + ".usdc"
    if not layer.Export(crate_path):
        raise RuntimeError(f"cannot export {crate_path}")
    return crate_path


def check_arkit_compliance(usdz_path):
    # `usdchecker --arkit` rules. usd-core 26.11 removed ComplianceChecker in
    # favour of UsdValidation, which has no ARKit rules yet.
    checker = UsdUtils.ComplianceChecker(arkit=True)
    checker.CheckCompliance(usdz_path)
    return {
        "checker": "ComplianceChecker(arkit=True)",
        "errors": list(checker.GetErrors()),
        "warnings": list(checker.GetWarnings()),
        "failedChecks": list(checker.GetFailedChecks()),
    }


def check_with_validation_framework(usdz_path):
    # Generic USD and USDZ rules only. The ARKit specifics this misses
    # (first entry, alignment, texture formats) are re-checked in Node.
    from pxr import UsdValidation

    registry = UsdValidation.ValidationRegistry()
    validators = registry.GetOrLoadValidatorsByName(
        [metadata.name for metadata in registry.GetAllValidatorMetadata()]
    )
    stage = Usd.Stage.Open(usdz_path)
    errors, warnings = [], []
    for error in UsdValidation.ValidationContext(validators).Validate(stage):
        if error.GetType() == UsdValidation.ValidationErrorType.Error:
            errors.append(error.GetErrorAsString())
        elif error.GetType() == UsdValidation.ValidationErrorType.Warn:
            warnings.append(error.GetErrorAsString())
    return {
        "checker": "UsdValidation (no ARKit rules)",
        "errors": errors,
        "warnings": warnings,
        "failedChecks": [],
    }


def check_compliance(usdz_path):
    if hasattr(UsdUtils, "ComplianceChecker"):
        return check_arkit_compliance(usdz_path)
    return check_with_validation_framework(usdz_path)


def package(layer_path, usdz_path):
    crate_path = convert_to_crate(layer_path)
    if not UsdUtils.CreateNewARKitUsdzPackage(Sdf.AssetPath(crate_path), usdz_path):
        raise RuntimeError("CreateNewARKitUsdzPackage failed")
    report = check_compliance(usdz_path)
    print_json(report)
    has_problems = report["errors"] or report["failedChecks"]
    return EXIT_NOT_COMPLIANT if has_problems else EXIT_OK


def main(arguments):
    if arguments == ["--probe"]:
        return probe()
    if len(arguments) != 2:
        print_json({"error": "usage: package_usdz.py <layer.usda> <output.usdz>"})
        return EXIT_USAGE
    try:
        return package(arguments[0], arguments[1])
    except Exception as error:  # reported to Node as JSON, never swallowed
        print_json({"error": str(error)})
        return EXIT_USAGE


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
