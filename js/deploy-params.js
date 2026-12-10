/*
 * QBBA 自主部署 - 可配置参数引擎
 * ------------------------------------------------------------------
 * 把用户在部署页填写的参数，精确替换进 standard-input.json 里的 QBBA.sol 源码。
 * 每条替换规则都会先校验原文出现次数，任一失败立即抛错，避免误替换导致编译失败。
 * 同一文件同时支持浏览器 (window.QBBA_PARAMS) 与 Node (module.exports)，便于本地编译验证。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.QBBA_PARAMS = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var OLD_TAX = "12d2c3a6e29502aa16bf9dd8d62b86dfc1dac3e8";

  var ITEM_PAR_OLD = [
    "        if (t == 3) return (75_000 ether, 30);",
    "        if (t == 2) return (60_000 ether, 18);",
    "        if (t == 1) return (50_000 ether, 12);",
    "        return (40_000 ether, 10);"
  ].join("\n");

  // 表单默认值（与当前线上字节码一致）
  var DEFAULTS = {
    taxWallet: "",
    tokenName: "CryptoPunks",
    tokenSymbol: "CRYPTOPUNKS",
    supplyFormal: "1000000000",
    supplyQuick: "530000",
    maxItems: "10000",
    mintPrice: "0.001",
    perBlockGlobal: "10",
    mintWindow: "7 days",
    settleWindow: "1 days",
    bridgePerItem: "50000",
    buyTaxPct: "2",
    sellTaxPct: "2",
    liquidityPct: "80",
    dividendPct: "30",
    buybackPct: "20",
    parApex: "75000",
    parRare: "60000",
    parUncommon: "50000",
    parCommon: "40000",
    weightApex: "30",
    weightRare: "18",
    weightUncommon: "12",
    weightCommon: "10",
    wrapBurnDiv: "50"
  };

  // ---- 校验工具 ----------------------------------------------------
  function isAddr(v) { return /^0x[a-fA-F0-9]{40}$/.test(String(v || "").trim()); }
  function isUint(v, min, max) {
    var s = String(v || "").trim();
    if (!/^\d+$/.test(s)) return false;
    var n = Number(s);
    return n >= min && n <= max && Number.isSafeInteger(n);
  }
  function isEther(v) { // 允许整数或最多 18 位小数
    var s = String(v || "").trim();
    return /^\d+(\.\d{1,18})?$/.test(s) && Number(s) > 0;
  }
  function isTime(v) {
    return /^\d+\s*(seconds?|minutes?|hours?|days?|weeks?)$/i.test(String(v || "").trim());
  }
  function isPct(v) {
    var s = String(v || "").trim();
    return /^\d{1,3}(\.\d)?$/.test(s) && Number(s) >= 0 && Number(s) <= 100;
  }
  function pctToBps(v) {
    var bps = Math.round(Number(String(v).trim()) * 100);
    if (!Number.isInteger(bps) || bps < 0 || bps > 10000) throw Error("税率超出范围 (0-100%)");
    return bps;
  }
  function cleanName(v) {
    var s = String(v || "").trim();
    if (!/^[A-Za-z0-9 ]{2,30}$/.test(s)) throw Error("代币名称只能含字母/数字/空格，长度 2-30");
    return s;
  }
  function cleanSymbol(v) {
    var s = String(v || "").trim();
    if (!/^[A-Za-z0-9]{2,12}$/.test(s)) throw Error("代币符号只能含字母/数字，长度 2-12");
    return s;
  }

  // ---- 主替换函数 --------------------------------------------------
  // cfg: 与 DEFAULTS 同结构的对象（字符串值）
  // 返回: 替换后的源码字符串；任何校验/替换失败都会 throw
  function apply(src, cfg) {
    cfg = cfg || {};
    var c = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      c[k] = cfg[k] === undefined || cfg[k] === null || String(cfg[k]).trim() === ""
        ? DEFAULTS[k] : String(cfg[k]).trim();
    });

    // 1) 逐项校验
    if (!isAddr(c.taxWallet)) throw Error("收款钱包地址不合法");
    var name = cleanName(c.tokenName), symbol = cleanSymbol(c.tokenSymbol);
    if (!isEther(c.supplyFormal)) throw Error("正式版供应量必须是正数");
    if (!isEther(c.supplyQuick)) throw Error("快速版供应量必须是正数");
    var quickMode = String(cfg.quickMode || "") === "true";
    // 快速模式下 maxItems 由 UI 锁定为 5（合约 quick 分支固定值），放宽校验下限
    if (quickMode) {
      if (c.maxItems !== "5") throw Error("快速测试模式总量固定为 5 张");
    } else if (!isUint(c.maxItems, 10, 1000000)) {
      throw Error("正式版总量须为 10 - 1000000 的整数");
    }
    if (!isEther(c.mintPrice)) throw Error("单次 mint 价格必须是正数");
    if (!isUint(c.perBlockGlobal, 1, 1000)) throw Error("每区块全局上限须为 1 - 1000 的整数");
    if (!isTime(c.mintWindow)) throw Error("铸造窗口格式应为如 '7 days' / '10 minutes'");
    if (!isTime(c.settleWindow)) throw Error("结算窗口格式应为如 '1 days' / '2 hours'");
    if (!isUint(c.bridgePerItem, 1, 1000000000)) throw Error("桥接储备倍数不合法");
    if (!isPct(c.buyTaxPct) || !isPct(c.sellTaxPct)) throw Error("税率须为 0 - 100");
    if (!isPct(c.liquidityPct)) throw Error("流动性比例须为 0 - 100");
    if (!isPct(c.dividendPct) || !isPct(c.buybackPct)) throw Error("分红/回购比例须为 0 - 100");
    if (Number(c.dividendPct) + Number(c.buybackPct) > 100) throw Error("分红 + 回购不能超过 100%");
    ["parApex", "parRare", "parUncommon", "parCommon"].forEach(function (k) {
      if (!isEther(c[k])) throw Error(k + " 必须是正数");
    });
    ["weightApex", "weightRare", "weightUncommon", "weightCommon"].forEach(function (k) {
      if (!isUint(c[k], 1, 1000000)) throw Error(k + " 必须是正整数");
    });
    if (!isUint(c.wrapBurnDiv, 2, 1000000)) throw Error("wrap 销毁分母须 >= 2");

    var buyBps = pctToBps(c.buyTaxPct), sellBps = pctToBps(c.sellTaxPct);
    var liq = Number(c.liquidityPct), div = Number(c.dividendPct), buy = Number(c.buybackPct);
    var walletPct = 100 - div - buy;

    // 源文件可能为 CRLF / LF，多行规则自动适配换行符
    var nl = src.indexOf("\r\n") >= 0 ? "\r\n" : "\n";
    var itemParOldAdaptive = ITEM_PAR_OLD.split("\n").join(nl);
    var itemParNew = [
      "        if (t == 3) return (" + c.parApex + " ether, " + c.weightApex + ");",
      "        if (t == 2) return (" + c.parRare + " ether, " + c.weightRare + ");",
      "        if (t == 1) return (" + c.parUncommon + " ether, " + c.weightUncommon + ");",
      "        return (" + c.parCommon + " ether, " + c.weightCommon + ");"
    ].join(nl);

    // 2) 替换规则：[原文, 新文, 期望出现次数]
    var rules = [
      ['hex"' + OLD_TAX + '"', 'hex"' + c.taxWallet.replace(/^0x/i, "").toLowerCase() + '"', 1],
      ['__ERC20_init("QBBA", "QBBA")', '__ERC20_init("' + name + '", "' + symbol + '")', 1],
      ['quickTest ? 530_000 ether : 1_000_000_000 ether',
       'quickTest ? ' + c.supplyQuick + ' ether : ' + c.supplyFormal + ' ether', 1],
      ['uint16 public constant buyTaxBps = 200;', 'uint16 public constant buyTaxBps = ' + buyBps + ';', 1],
      ['uint16 public constant sellTaxBps = 200;', 'uint16 public constant sellTaxBps = ' + sellBps + ';', 1],
      ['maxItems = quick ? 5 : 10_000;', 'maxItems = quick ? 5 : ' + c.maxItems + ';', 1],
      ['require(maxItems == 5 || maxItems == 10_000, "Invalid profile");',
       'require(maxItems == 5 || maxItems == ' + c.maxItems + ', "Invalid profile");', 1],
      ['uint256 public constant MINT_PRICE = 0.001 ether;',
       'uint256 public constant MINT_PRICE = ' + c.mintPrice + ' ether;', 1],
      ['require(mintedInBlock < 10, "Block full");',
       'require(mintedInBlock < ' + c.perBlockGlobal + ', "Block full");', 1],
      ['quick ? 10 minutes : 7 days', 'quick ? 10 minutes : ' + c.mintWindow, 1],
      ['maxItems == 5 ? 10 minutes : 7 days', 'maxItems == 5 ? 10 minutes : ' + c.mintWindow, 1],
      ['maxItems == 5 ? 1 hours : 1 days', 'maxItems == 5 ? 1 hours : ' + c.settleWindow, 1],
      ['quick ? 265_000 ether : maxItems * 50_000 ether',
       'quick ? 265_000 ether : maxItems * ' + c.bridgePerItem + ' ether', 1],
      ['uint256 bnb = principal * 80 / 100;', 'uint256 bnb = principal * ' + liq + ' / 100;', 1],
      ['uint256 dividendShare = msg.value * 30 / 100;', 'uint256 dividendShare = msg.value * ' + div + ' / 100;', 1],
      ['uint256 buybackShare = msg.value * 20 / 100;', 'uint256 buybackShare = msg.value * ' + buy + ' / 100;', 1],
      [itemParOldAdaptive, itemParNew, 1],
      ['uint256 burned = par / 50;', 'uint256 burned = par / ' + c.wrapBurnDiv + ';', 1]
    ];

    // 3) 执行替换（先全部校验出现次数，再统一替换，避免部分替换污染）
    rules.forEach(function (r, i) {
      var n = src.split(r[0]).length - 1;
      if (n !== r[2]) throw Error("规则 #" + (i + 1) + " 匹配次数异常: 期望 " + r[2] + " 实际 " + n);
    });
    rules.forEach(function (r) {
      src = src.split(r[0]).join(r[1]);
    });

    return { src: src, derived: { buyBps: buyBps, sellBps: sellBps, walletPct: walletPct } };
  }

  return {
    apply: apply,
    DEFAULTS: DEFAULTS,
    OLD_TAX: OLD_TAX,
    validators: {
      isAddr: isAddr, isUint: isUint, isEther: isEther, isTime: isTime,
      isPct: isPct, cleanName: cleanName, cleanSymbol: cleanSymbol, pctToBps: pctToBps
    }
  };
});
