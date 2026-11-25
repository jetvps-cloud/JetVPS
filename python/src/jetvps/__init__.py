"""Official JetVPS API client — https://jetvps.cloud/developers/

    from jetvps import JetVPS
    jv = JetVPS(api_key="jv_live_…")          # or JETVPS_API_KEY in the environment
    for p in jv.plans(location="de-fra"):
        print(p["code"], p["month_price_rub"])
"""

from .client import DEFAULT_BASE_URL, JetVPS, JetVPSError

__all__ = ["DEFAULT_BASE_URL", "JetVPS", "JetVPSError", "__version__"]
__version__ = "0.1.0"
