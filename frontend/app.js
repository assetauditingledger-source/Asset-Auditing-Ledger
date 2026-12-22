(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const tokenKey = "magnus-ledger-token";
  const legacySettingsKey = "magnus-ledger-settings";
  let branches = [];
  let assetTypes = [];
  let assets = [];
  let manualAssetCounts = [];
  let assetColumnFilters = {};
  let currentUser = null;
  let activeView = "assets";
  const loginView = $("#loginView");
  const app = $("#app");

  async function request(path, options = {}) {
    const token = sessionStorage.getItem(tokenKey);
    const headers = new Headers(options.headers || {});
    if (token) headers.set("Authorization", `Bearer ${token}`);
    if (options.body && !(options.body instanceof Blob)) headers.set("Content-Type", "application/json");
    let response;
    try {
      response = await fetch(path, { ...options, headers });
    } catch (error) {
      throw new Error("Could not reach the API. Check that the FastAPI server is running.");
    }
    const text = await response.text();
    let result = null;
    if (text) {
      try { result = JSON.parse(text); } catch { result = text; }
    }
    if (!response.ok) {
      if (response.status === 401) {
        sessionStorage.removeItem(tokenKey);
        showLogin();
      }
      const detail = result && typeof result === "object" ? result.detail : result;
      throw new Error(detail || `Request failed (${response.status})`);
    }
    return result;
  }

  function notify(text, isError = false) {
    const message = $("#message");
    message.textContent = text;
    message.classList.toggle("error", isError);
    message.classList.remove("hidden");
    if (!loginView.classList.contains("hidden")) {
      const loginMessage = $("#loginMessage");
      loginMessage.textContent = text;
      loginMessage.classList.toggle("error", isError);
      loginMessage.classList.remove("hidden");
    }
  }

  function clearAppNotice() {
    const message = $("#message");
    message.textContent = "";
    message.classList.remove("error");
    message.classList.add("hidden");
  }

  function showLogin() {
    app.classList.add("hidden");
    loginView.classList.remove("hidden");
    const loginMessage = $("#loginMessage");
    loginMessage.textContent = "";
    loginMessage.classList.remove("error");
    loginMessage.classList.add("hidden");
  }

  function logout() {
    sessionStorage.removeItem(tokenKey);
    currentUser = null;
    assets = [];
    branches = [];
    assetTypes = [];
    assetColumnFilters = {};
    app.classList.remove("branch-user-app");
    drawOptions();
    showLogin();
  }

  function showApp() {
    loginView.classList.add("hidden");
    app.classList.remove("hidden");
    const admin = currentUser && currentUser.is_admin;
    const defaultView = "assets";
    const identity = currentUser
      ? `${currentUser.username}${currentUser.branch_name ? ` · ${currentUser.branch_name}` : ""}`
      : "Signed in";
    activeView = defaultView;
    app.classList.toggle("branch-user-app", !admin);
    $("#branchCountDescription").classList.toggle("hidden", !admin);
    $("#sidebar").classList.toggle("hidden", !admin);
    $("#branchUserHeader").classList.toggle("hidden", admin);
    $("#identity").textContent = identity;
    $("#branchUserIdentity").textContent = identity;
    for (const id of ["adminReportNav", "adminUsersNav", "adminSettingsNav"]) {
      $(`#${id}`).classList.toggle("hidden", !admin);
    }
    $$("#navigation button").forEach(button => {
      if (button.dataset.view === defaultView) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    $$("[data-panel]").forEach(panel => {
      panel.classList.toggle("hidden", panel.dataset.panel !== defaultView);
    });
    clearAppNotice();
    drawOptions();
  }

  async function loadCurrentUser() {
    const profile = await request("/user/me");
    if (
      !profile ||
      typeof profile.username !== "string" ||
      typeof profile.is_admin !== "boolean" ||
      !(profile.branch_id === null || (Number.isSafeInteger(profile.branch_id) && profile.branch_id > 0))
    ) {
      throw new Error("The current-user response was invalid.");
    }
    currentUser = profile;
  }

  function fillSelect(select, items, placeholder) {
    select.replaceChildren();
    const first = document.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    first.hidden = true;
    select.append(first);
    for (const item of items) {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.name;
      select.append(option);
    }
  }

  function drawOptions() {
    const assignedBranchId = currentUser && !currentUser.is_admin && currentUser.branch_id
      ? String(currentUser.branch_id)
      : "";
    for (const select of $$('select[name="branch"]')) {
      fillSelect(select, branches, "Choose branch");
      if (assignedBranchId && branches.some(branch => String(branch.id) === assignedBranchId)) {
        select.value = assignedBranchId;
      }
    }
    const countBranchSelect = $("#branchAssetCountBranch");
    if (countBranchSelect) {
      const selectedCountBranch = countBranchSelect.value;
      fillSelect(countBranchSelect, branches, "Choose branch");
      if (currentUser && currentUser.is_admin) {
        const allOption = document.createElement("option");
        allOption.value = "all";
        allOption.textContent = "ALL";
        countBranchSelect.insertBefore(allOption, countBranchSelect.options[1]);
      }
      const defaultCountBranch = assignedBranchId || selectedCountBranch;
      if (defaultCountBranch === "all" || branches.some(branch => String(branch.id) === defaultCountBranch)) {
        countBranchSelect.value = defaultCountBranch;
      }
      countBranchSelect.disabled = branches.length === 0;
    }
    const assetBranchSelect = $('select[name="branch_id"]');
    fillSelect(assetBranchSelect, branches, "Choose branch");
    if (assignedBranchId && branches.some(branch => String(branch.id) === assignedBranchId)) {
      assetBranchSelect.value = assignedBranchId;
    }
    for (const select of $$('select[name="type"], select[name="asset_type_id"]')) fillSelect(select, assetTypes, "Choose asset type");
    const noBranches = branches.length === 0;
    $('select[name="branch"]').disabled = noBranches;
    $('#userForm button[type="submit"]').disabled = noBranches;
    $("#userBranchStatus").classList.toggle("hidden", !noBranches);
    $("#userBranchStatus").firstChild.textContent = currentUser && !currentUser.is_admin
      ? "Your account has no assigned branch. Ask an administrator to assign one. "
      : "No branches exist in the database, so a user cannot be saved yet. Add a branch in Settings first. ";
    $("#openSettingsForBranch").classList.toggle("hidden", Boolean(currentUser && !currentUser.is_admin));
  }

  function renderCatalog(list, items, label) {
    list.replaceChildren();
    if (!items.length) {
      const empty = document.createElement("li");
      empty.textContent = `No ${label} found.`;
      list.append(empty);
      return;
    }
    for (const item of items) {
      const entry = document.createElement("li");
      entry.textContent = `${item.id} · ${item.name}`;
      list.append(entry);
    }
  }

  function validateCatalog(items, label) {
    if (!Array.isArray(items)) throw new Error(`${label} response was not a list.`);
    return items.map(item => {
      if (!item || !Number.isSafeInteger(item.id) || item.id < 1 || typeof item.name !== "string" || !item.name.trim()) {
        throw new Error(`${label} response contains an invalid entry.`);
      }
      return { id: item.id, name: item.name.trim().toUpperCase() };
    });
  }

  function readLegacyCatalogs() {
    const stored = localStorage.getItem(legacySettingsKey);
    if (!stored) return { branches: [], types: [] };
    let settings;
    try {
      settings = JSON.parse(stored);
    } catch {
      throw new Error("Saved catalog settings could not be read. They have been left unchanged.");
    }
    if (!settings || typeof settings !== "object") {
      throw new Error("Saved catalog settings have an invalid format. They have been left unchanged.");
    }
    return {
      branches: Array.isArray(settings.branches) ? settings.branches : [],
      types: Array.isArray(settings.types) ? settings.types : []
    };
  }

  async function migrateLegacyCatalogs(legacy, loadedBranches, loadedAssetTypes) {
    let imported = 0;
    const entries = [
      { source: legacy.branches, target: loadedBranches, path: "/branch/add", field: "branch_name", idField: "branch_id" },
      { source: legacy.types, target: loadedAssetTypes, path: "/asset-type/add", field: "type_name", idField: "asset_type_id" }
    ];
    for (const catalog of entries) {
      for (const entry of catalog.source) {
        if (!entry || typeof entry.name !== "string") continue;
        const name = entry.name.trim().toUpperCase();
        if (!name || catalog.target.some(item => item.name === name)) continue;
        if (catalog.field === "branch_name" && name === "ADMIN") continue;

        const result = await request(catalog.path, {
          method: "POST",
          body: JSON.stringify({ [catalog.field]: name })
        });
        const id = result && result[catalog.idField];
        if (!Number.isSafeInteger(id) || id < 1) {
          throw new Error(`The server did not return a valid ID for ${name}.`);
        }
        catalog.target.push({ id, name });
        imported++;
      }
    }
    return imported;
  }

  async function loadCatalogs() {
    try {
      const legacy = readLegacyCatalogs();
      let [branchResult, typeResult] = await Promise.all([
        request("/branch/list"),
        request("/asset-type/list")
      ]);
      let loadedBranches = validateCatalog(branchResult, "Branch catalog");
      let loadedAssetTypes = validateCatalog(typeResult, "Asset-type catalog");
      let imported = 0;
      let migrationError = null;
      try {
        imported = await migrateLegacyCatalogs(legacy, loadedBranches, loadedAssetTypes);
      } catch (error) {
        migrationError = error;
      }
      if (imported || migrationError) {
        [branchResult, typeResult] = await Promise.all([
          request("/branch/list"),
          request("/asset-type/list")
        ]);
        loadedBranches = validateCatalog(branchResult, "Branch catalog");
        loadedAssetTypes = validateCatalog(typeResult, "Asset-type catalog");
      }
      branches = loadedBranches;
      assetTypes = loadedAssetTypes;
      drawOptions();
      renderBranchAssetCounts();
      renderCatalog($("#branchCatalogList"), branches, "branches");
      renderCatalog($("#typeCatalogList"), assetTypes, "asset types");
      if (migrationError) {
        notify(`Database lists loaded, but saved entries could not all be restored: ${migrationError.message}`, true);
      }
      return true;
    } catch (error) {
      notify(`Could not load branch and asset-type lists: ${error.message}`, true);
      return false;
    }
  }

  async function submitCatalogEntry(event, path, field) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await request(path, {
        method: "POST",
        body: JSON.stringify({ [field]: form.elements[field].value.trim().toUpperCase() })
      });
      form.reset();
      if (!await loadCatalogs()) return;
      notify(result.message || "Catalog entry added.");
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function uppercaseInput(event) {
    const input = event.currentTarget;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    input.value = input.value.toUpperCase();
    input.setSelectionRange(start, end);
  }

  function gradeClass(quality) {
    const grade = String(quality || "").trim().toUpperCase();
    return ["A", "B", "C", "D"].includes(grade) ? `grade-${grade.toLowerCase()}` : "";
  }

  function formatCapacity(value) {
    const text = String(value ?? "").trim();
    return /^\d+(?:\.\d+)?$/.test(text) ? `${text} GB` : value;
  }

  function renderBranchAssetCounts() {
    const body = $("#branchAssetCountRows");
    const table = $("#branchAssetCountTable");
    const empty = $("#branchAssetCountsEmpty");
    const selectedBranchId = $("#branchAssetCountBranch").value;
    body.replaceChildren();
    const normalize = value => String(value || "").trim().toUpperCase();
    const countTypes = assetTypes
      .filter(type => ["MOBILE", "LAPTOP"].includes(normalize(type.name)))
      .sort((first, second) => {
        const firstName = normalize(first.name);
        const secondName = normalize(second.name);
        return firstName === secondName ? 0 : firstName === "MOBILE" ? -1 : 1;
      });
    const allBranches = selectedBranchId === "all" && currentUser?.is_admin;
    const selectedBranch = allBranches
      ? null
      : branches.find(branch => String(branch.id) === selectedBranchId);
    if (!branches.length || !countTypes.length || (!allBranches && !selectedBranch)) {
      table.classList.add("hidden");
      empty.classList.remove("hidden");
      empty.textContent = !branches.length
        ? "No accessible branches are available."
        : !countTypes.length
          ? "Mobile and Laptop asset types are not available."
          : "Select a branch to view its report.";
      return;
    }
    table.classList.remove("hidden");
    empty.classList.add("hidden");

    const branchIds = new Map(branches.map(branch => [normalize(branch.name), branch.id]));
    const typeIds = new Map(countTypes.map(type => [normalize(type.name), type.id]));
    const savedCounts = new Map();
    for (const asset of assets) {
      const branchId = branchIds.get(normalize(asset.branch_name));
      const typeId = typeIds.get(normalize(asset.asset_type));
      if (branchId === undefined || typeId === undefined) continue;
      const key = allBranches ? `all:${typeId}` : `${branchId}:${typeId}`;
      savedCounts.set(key, (savedCounts.get(key) || 0) + 1);
    }
    const manualCounts = new Map(
      manualAssetCounts.map(record => [`${record.branch_id}:${record.asset_type_id}`, record.count])
    );

    for (const type of countTypes) {
      const key = allBranches
        ? `all:${type.id}`
        : `${selectedBranch.id}:${type.id}`;
      const row = document.createElement("tr");
      const typeCell = document.createElement("td");
      typeCell.textContent = type.name;
      const savedCell = document.createElement("td");
      savedCell.textContent = String(savedCounts.get(key) || 0);
      const manualCell = document.createElement("td");
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.max = "2147483647";
      input.step = "1";
      if (allBranches) {
        const manualTotal = manualAssetCounts
          .filter(record => record.asset_type_id === type.id)
          .reduce((total, record) => total + record.count, 0);
        input.value = String(manualTotal);
        input.disabled = true;
        input.setAttribute("aria-label", `ALL branches ${type.name} manual count`);
      } else {
        input.value = manualCounts.has(key) ? String(manualCounts.get(key)) : "";
        input.placeholder = "Enter count";
        input.setAttribute("aria-label", `${selectedBranch.name} ${type.name} manual count`);
      }
      manualCell.append(input);
      const actionCell = document.createElement("td");
      const saveButton = document.createElement("button");
      saveButton.type = "button";
      saveButton.className = "primary";
      saveButton.textContent = allBranches ? "View only" : "Save";
      saveButton.disabled = allBranches;
      if (!allBranches) {
        saveButton.addEventListener("click", () => saveManualBranchCount(
          selectedBranch.id,
          type.id,
          selectedBranch.name,
          type.name,
          input,
          saveButton
        ));
      }
      actionCell.append(saveButton);
      row.append(typeCell, savedCell, manualCell, actionCell);
      body.append(row);
    }
  }

  async function saveManualBranchCount(branchId, assetTypeId, branchName, typeName, input, button) {
    const count = Number(input.value);
    if (!input.value.trim() || !Number.isSafeInteger(count) || count < 0 || count > 2147483647) {
      notify("Enter a whole number from 0 to 2,147,483,647 for the manual count.", true);
      input.focus();
      return;
    }
    button.disabled = true;
    try {
      const saved = await request("/asset/manual-count", {
        method: "PUT",
        body: JSON.stringify({ branch_id: branchId, asset_type_id: assetTypeId, count })
      });
      if (
        !saved ||
        saved.branch_id !== branchId ||
        saved.asset_type_id !== assetTypeId ||
        saved.count !== count
      ) {
        throw new Error("The saved manual count response was invalid.");
      }
      const index = manualAssetCounts.findIndex(
        record => record.branch_id === branchId && record.asset_type_id === assetTypeId
      );
      if (index < 0) manualAssetCounts.push(saved);
      else manualAssetCounts[index] = saved;
      renderBranchAssetCounts();
      notify(`${branchName} · ${typeName} manual count saved.`);
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function renderAssets() {
    const query = $("#assetSearch").value.trim().toLowerCase();
    const columns = [
      ["grade", asset => asset.quality],
      ["branch", asset => asset.branch_name],
      ["asset", asset => asset.asset_name],
      ["type", asset => asset.asset_type],
      ["currentUser", asset => asset.user],
      ["imei1", asset => asset.imei1],
      ["imei2", asset => asset.imei2],
      ["simHolder", asset => asset.sim_holder],
      ["simNumber", asset => asset.sim_number],
      ["purchaseDate", asset => asset.purchase_date],
      ["warrantyExpiry", asset => asset.warranty_expiry],
      ["ram", asset => formatCapacity(asset.ram)],
      ["rom", asset => formatCapacity(asset.rom)],
      ["status", asset => asset.current_status],
      ["dateOfDamage", asset => asset.date_of_damage],
      ["damagedPart", asset => asset.what_damaged]
    ];
    const head = $("#assetTableHead");
    const labels = ["Grade", "Branch", "Asset", "Type", "Current user", "IMEI 1", "IMEI 2", "SIM holder", "SIM number", "Purchase date", "Warranty expiry", "RAM", "ROM", "Status", "Date of damage", "Damaged part"];
    const headerRow = document.createElement("tr");
    const displayColumnValue = (key, value) => {
      const text = String(value ?? "").trim();
      return key === "grade" && (!text || text === "NA") ? "–" : text || "–";
    };
    const assetMatchesTextAndOtherFilters = (asset, excludedKey) => {
      if (query && !Object.values(asset).some(value => String(value ?? "").toLowerCase().includes(query))) return false;
      return columns.every(([key, getter]) => {
        if (key === excludedKey) return true;
        const selected = assetColumnFilters[key];
        if (!selected) return true;
        if (Array.isArray(selected)) {
          if (selected.length === 0) return false;
          return selected.includes(displayColumnValue(key, getter(asset)));
        }
        return displayColumnValue(key, getter(asset)) === selected;
      });
    };
    columns.forEach(([key, getter], index) => {
      const th = document.createElement("th");
      const title = document.createElement("span");
      title.textContent = labels[index];
      const filterWrap = document.createElement("div");
      filterWrap.className = "table-column-filter";
      const filterButton = document.createElement("button");
      filterButton.type = "button";
      filterButton.className = "table-filter-button";
      filterButton.textContent = "▼";
      filterButton.setAttribute("aria-label", `Filter ${labels[index]}`);
      const menu = document.createElement("div");
      menu.className = "table-filter-menu hidden";

      const addFilterOption = (text, value) => {
        const option = document.createElement("label");
        option.className = "table-filter-option";
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = value;
        checkbox.checked = Array.isArray(assetColumnFilters[key])
          ? assetColumnFilters[key].includes(value)
          : Boolean(value) && assetColumnFilters[key] === value;
        checkbox.addEventListener("change", () => {
          const selected = [...optionList.querySelectorAll("input:checked")]
            .map(input => input.value)
            .filter(Boolean);
          pendingSelections[key] = selected;
          const allCheckbox = selectAllRow.querySelector("input");
          allCheckbox.checked = selected.length === values.length;
        });
        const textSpan = document.createElement("span");
        textSpan.textContent = text;
        option.append(checkbox, textSpan);
        return option;
      };

      const values = [...new Set(
        assets
          .filter(asset => assetMatchesTextAndOtherFilters(asset, key))
          .map(asset => displayColumnValue(key, getter(asset)))
      )].sort((a, b) => a.localeCompare(b));

      const pendingSelections = {};
      const sortButtons = document.createElement("div");
      sortButtons.className = "table-filter-sort";
      const sortAscending = document.createElement("button");
      sortAscending.type = "button";
      sortAscending.textContent = "Sort Ascending";
      sortAscending.addEventListener("click", () => {
        renderFilterValues([...values].sort((a, b) => a.localeCompare(b)));
      });
      const sortDescending = document.createElement("button");
      sortDescending.type = "button";
      sortDescending.textContent = "Sort Descending";
      sortDescending.addEventListener("click", () => {
        renderFilterValues([...values].sort((a, b) => b.localeCompare(a)));
      });
      sortButtons.append(sortAscending, sortDescending);

      const search = document.createElement("input");
      search.type = "search";
      search.className = "table-filter-search";
      search.placeholder = "Search values...";
      search.setAttribute("aria-label", `Search ${labels[index]} values`);

      const selectAllRow = document.createElement("label");
      selectAllRow.className = "table-filter-option";
      const selectAll = document.createElement("input");
      selectAll.type = "checkbox";
      selectAll.checked = values.length > 0 && values.every(value =>
        pendingSelections[key]?.includes(value)
      );
      selectAll.addEventListener("change", () => {
        optionList.querySelectorAll("input").forEach(input => {
          input.checked = selectAll.checked;
        });
        pendingSelections[key] = selectAll.checked ? [...values] : [];
      });
      selectAllRow.append(selectAll, document.createTextNode("Select all"));

      const optionList = document.createElement("div");
      optionList.className = "table-filter-options";
      let pending = assetColumnFilters[key];
      pendingSelections[key] = Array.isArray(pending)
        ? [...pending]
        : pending
          ? [pending]
          : [...values];
      if (!assetColumnFilters[key]) selectAll.checked = true;

      const renderFilterValues = (visibleValues) => {
        optionList.replaceChildren();
        for (const value of visibleValues) {
          const option = addFilterOption(value, value);
          const checkbox = option.querySelector("input");
          checkbox.checked = pendingSelections[key].includes(value);
          optionList.append(option);
        }
      };
      search.addEventListener("input", () => {
        const queryText = search.value.trim().toLowerCase();
        renderFilterValues(values.filter(value => value.toLowerCase().includes(queryText)));
      });

      const footer = document.createElement("div");
      footer.className = "table-filter-actions";
      const clearButton = document.createElement("button");
      clearButton.type = "button";
      clearButton.textContent = "Clear Filter";
      clearButton.addEventListener("click", () => {
        assetColumnFilters[key] = "";
        pendingSelections[key] = [...values];
        selectAll.checked = true;
        optionList.querySelectorAll("input").forEach(input => { input.checked = true; });
        menu.classList.add("hidden");
        renderAssets();
      });
      const cancelButton = document.createElement("button");
      cancelButton.type = "button";
      cancelButton.textContent = "Cancel";
      cancelButton.addEventListener("click", () => menu.classList.add("hidden"));
      const okButton = document.createElement("button");
      okButton.type = "button";
      okButton.className = "primary";
      okButton.textContent = "OK";
      okButton.addEventListener("click", () => {
        const selected = pendingSelections[key];
        assetColumnFilters[key] = selected.length === values.length ? "" : [...selected];
        menu.classList.add("hidden");
        renderAssets();
      });
      footer.append(clearButton, cancelButton, okButton);

      renderFilterValues(values);
      menu.append(sortButtons, search, selectAllRow, optionList, footer);
      filterButton.addEventListener("click", event => {
        event.stopPropagation();
        $$(".table-filter-menu").forEach(other => {
          if (other !== menu) other.classList.add("hidden");
        });
        menu.classList.toggle("hidden");
      });
      menu.addEventListener("click", event => event.stopPropagation());
      filterWrap.append(filterButton, menu);
      if (index === 0) {
        menu.style.left = "0";
        menu.style.transform = "none";
      }
      th.append(title, filterWrap);
      headerRow.append(th);
    });
    head.replaceChildren(headerRow);

    const rows = assets.filter(asset => {
      if (query && !Object.values(asset).some(value => String(value ?? "").toLowerCase().includes(query))) return false;
      return columns.every(([key, getter]) => {
        const selected = assetColumnFilters[key];
        if (!selected) return true;
        const text = String(getter(asset) ?? "").trim();
        const display = key === "grade" && (!text || text === "NA")
          ? "–"
          : text || "–";
        if (Array.isArray(selected)) {
          if (selected.length === 0) return false;
          return selected.includes(display);
        }
        return display === selected;
      });
    });
    const tbody = $("#assetRows");
    tbody.replaceChildren();
    for (const asset of rows) {
      const tr = document.createElement("tr");
      const values = [
        { grade: asset.quality },
        asset.branch_name,
        asset.asset_name,
        asset.asset_type,
        asset.user,
        asset.imei1,
        asset.imei2,
        asset.sim_holder,
        asset.sim_number,
        asset.purchase_date,
        asset.warranty_expiry,
        formatCapacity(asset.ram),
        formatCapacity(asset.rom),
        asset.current_status,
        asset.date_of_damage,
        asset.what_damaged
      ];
      values.forEach((value, index) => {
        const td = document.createElement("td");
        if (index === 0) {
          const badge = document.createElement("span");
          badge.className = `grade ${gradeClass(value.grade)}`.trim();
          badge.textContent = !value.grade || value.grade === "NA" ? "–" : value.grade;
          td.append(badge);
        } else {
          td.textContent = value ?? "–";
        }
        tr.append(td);
      });
      tbody.append(tr);
    }
    $("#assetEmpty").classList.toggle("hidden", rows.length > 0);
  }

  async function loadAssets() {
    try {
      const [result, manualCountResult] = await Promise.all([
        request("/asset/list"),
        request("/asset/manual-counts")
      ]);
      if (!Array.isArray(result)) throw new Error("The asset list response was not an array.");
      if (!Array.isArray(manualCountResult)) throw new Error("The manual branch count response was not an array.");
      assets = result;
      manualAssetCounts = manualCountResult;
      renderAssets();
      renderBranchAssetCounts();
      if (activeView === "report") renderReport();
    } catch (error) {
      notify(error.message, true);
    }
  }

  function renderReport() {
    const { byBranch, grades } = reportData();
    const total = assets.length;
    $("#reportStats").replaceChildren(
      statCard(total, "Assets visible"),
      ...Object.entries(grades).map(([grade, count]) => statCard(count, `Grade ${grade}`))
    );
    const tbody = $("#reportRows");
    tbody.replaceChildren();
    for (const [name, data] of byBranch) {
      const tr = document.createElement("tr");
      [name, data.total, data.grades.A, data.grades.B, data.grades.C, data.grades.D, data.other].forEach(value => {
        const td = document.createElement("td");
        td.textContent = value;
        tr.append(td);
      });
      tbody.append(tr);
    }
    $("#reportEmpty").classList.toggle("hidden", byBranch.size > 0);
  }

  function reportData() {
    const byBranch = new Map();
    const grades = { A: 0, B: 0, C: 0, D: 0 };
    for (const asset of assets) {
      const name = asset.branch_name || "Unknown branch";
      if (!byBranch.has(name)) byBranch.set(name, { total: 0, grades: { A: 0, B: 0, C: 0, D: 0 }, other: 0 });
      const record = byBranch.get(name);
      record.total++;
      const grade = String(asset.quality || "").trim().toUpperCase();
      if (Object.prototype.hasOwnProperty.call(record.grades, grade)) record.grades[grade]++;
      else record.other++;
      if (Object.prototype.hasOwnProperty.call(grades, grade)) grades[grade]++;
    }
    return { byBranch, grades };
  }

  function downloadReport() {
    const { byBranch } = reportData();
    const rows = [["Branch", "Assets", "Grade A", "Grade B", "Grade C", "Grade D", "Other grades"]];
    for (const [name, data] of byBranch) rows.push([name, data.total, data.grades.A, data.grades.B, data.grades.C, data.grades.D, data.other]);
    const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "magnus-asset-report.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function statCard(value, title) {
    const card = document.createElement("div");
    card.className = "stat";
    const amount = document.createElement("strong");
    amount.textContent = value;
    const caption = document.createElement("span");
    caption.textContent = title;
    card.append(amount, caption);
    return card;
  }

  const gbOf = text => { const m = String(text || "").match(/([\d.]+)\s*(tb|gb|mb)?/i); if (!m) return 0; const n = parseFloat(m[1]), u = (m[2] || "gb").toLowerCase(); return u === "tb" ? n * 1024 : u === "mb" ? n / 1024 : n; };
  const luhnOk = n => /^\d{15}$/.test(n) && [...n].reduce((t, c, i) => { let d = +c * (i % 2 ? 2 : 1); return t + (d > 9 ? d - 9 : d); }, 0) % 10 === 0;
  const isPhoneType = name => /MOBILE|PHONE|TABLET/i.test(name || "");
  const isLaptopType = name => String(name || "").trim().toUpperCase() === "LAPTOP";
  function computeGrade(form) {
    const f = new FormData(form), typeSelect = form.elements.asset_type_id;
    if (!typeSelect.value) return "";
    const typeName = typeSelect.selectedOptions[0] ? typeSelect.selectedOptions[0].textContent : "";
    const status = f.get("current_status");
    if (status === "DAMAGED" || status === "RETIRED") return "NA";
    if (!isPhoneType(typeName)) return "NA";
    const bought = new Date(f.get("purchase_date")), ram = gbOf(f.get("ram")), rom = gbOf(f.get("rom"));
    if (isNaN(bought) || !ram || !rom) return "";
    const age = (Date.now() - bought) / 864e5, damaged = status !== "WORKING";
    if (ram >= 6 && rom >= 256 && age <= 730) return age <= 365 && !damaged ? "A" : "B";
    return ram >= 4 && rom >= 128 ? "C" : "D";
  }
  function refreshAssetForm() {
    const form = $("#assetForm"), typeName = form.elements.asset_type_id.selectedOptions[0]?.textContent || "";
    const laptop = isLaptopType(typeName), status = form.elements.current_status.value, g = computeGrade(form);
    $$(".non-laptop", form).forEach(field => field.classList.toggle("hidden", laptop));
    for (const name of ["imei1", "purchase_date", "ram", "rom"]) {
      form.elements[name].required = !laptop;
    }
    const needsSimNumber = !laptop && form.elements.sim_holder.value !== "NO SIM";
    $("#simNumberField").classList.toggle("hidden", !needsSimNumber);
    form.elements.sim_number.required = needsSimNumber;
    if (!needsSimNumber) form.elements.sim_number.value = "";
    form.elements.current_status.required = true;
    $$(".dmg", form).forEach(l => l.classList.toggle("hidden", status === "WORKING"));
    form.elements.quality.value = g;
    $("#captureInstructions").firstChild.textContent = laptop
      ? "Use the camera to capture device name, RAM, and storage when shown. "
      : "Use the camera buttons to capture device details, RAM, storage, and IMEI. Capture the IMEI from a separate label if needed. ";
  }
  async function analyzeAssetImage(file, purpose) {
    const response = await request(`/image/analyze?image_purpose=${encodeURIComponent(purpose)}`, {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type }
    });
    return response;
  }

  const imagePurposeLabels = {
    device: "device details",
    imei: "IMEI",
    warranty: "warranty expiry"
  };
  const imageFieldsByPurpose = {
    device: [["asset_name", "device_name"], ["ram", "ram"], ["rom", "rom"]],
    imei: [["imei1", "imei1"], ["imei2", "imei2"]],
    warranty: [["warranty_expiry", "warranty_expiry"]]
  };
  const imageProcessingDialog = $("#imageProcessingDialog");
  function startImageProcessing(purpose) {
    $("#imageProcessingTitle").textContent = `Analyzing ${imagePurposeLabels[purpose]}`;
    const status = $("#imageProcessingStatus");
    status.textContent = "Please wait while AI processes the image…";
    status.dataset.state = "pending";
    $("#imageProcessingSpinner").classList.remove("hidden");
    $("#closeImageProcessing").classList.add("hidden");
    imageProcessingDialog.showModal();
  }
  function finishImageProcessing(message, state) {
    const status = $("#imageProcessingStatus");
    status.textContent = message;
    status.dataset.state = state;
    $("#imageProcessingSpinner").classList.add("hidden");
    $("#closeImageProcessing").classList.remove("hidden");
  }
  function setImageStatus(message, state) {
    const note = $("#captureStatus");
    note.textContent = message;
    note.dataset.state = state;
  }
  function normalizeCapacity(value) {
    const text = value.trim().replace(/^(?:ram|rom|storage)(?:\s+capacity)?\s*[:=-]?\s*/i, "");
    const match = text.match(/^(\d+(?:\.\d+)?)\s*(TB|GB|MB)\b/i);
    return match ? `${Number(match[1])} ${match[2].toUpperCase()}` : text;
  }
  function fieldsForImagePurpose(purpose) {
    const fields = imageFieldsByPurpose[purpose];
    if (!fields) throw new Error(`Unsupported image purpose: ${purpose}`);
    return fields;
  }
  async function readCapturedFile(file, purpose) {
    const form = $("#assetForm");
    const fields = fieldsForImagePurpose(purpose);
    if (!fields.some(([fieldName]) => !form.elements[fieldName].value.trim())) {
      setImageStatus(`The ${imagePurposeLabels[purpose]} are already entered; no values were changed.`, "success");
      return;
    }
    startImageProcessing(purpose);
    setImageStatus(`Analyzing image for ${imagePurposeLabels[purpose]} with AI…`, "pending");
    try {
      const result = await analyzeAssetImage(file, purpose);
      if (!result || typeof result !== "object") throw new Error("Image analysis returned no fields.");
      let filled = 0;
      const unsupportedValues = [];
      for (const [fieldName, resultName] of fields) {
        const target = form.elements[fieldName];
        const rawValue = result[resultName];
        if (!target || rawValue == null || target.value.trim()) continue;
        const value = String(rawValue).trim();
        if (!value) continue;
        if (target instanceof HTMLSelectElement) {
          const comparableValue = ["ram", "rom"].includes(fieldName)
            ? normalizeCapacity(value)
            : value;
          const option = [...target.options].find(item => {
            const optionValue = ["ram", "rom"].includes(fieldName)
              ? normalizeCapacity(item.value)
              : item.value.trim();
            return optionValue.toLowerCase() === comparableValue.toLowerCase();
          });
          if (!option) {
            unsupportedValues.push(`${fieldName.toUpperCase()}: ${value}`);
            continue;
          }
          target.value = option.value;
        } else {
          target.value = value;
          if (target.value !== value) continue;
        }
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
        filled++;
      }
      const filledMessage = filled
        ? `AI filled ${filled} ${imagePurposeLabels[purpose]} field${filled === 1 ? "" : "s"}. Check the values before saving.`
        : "";
      const unsupportedMessage = unsupportedValues.length
        ? `AI found ${unsupportedValues.join(", ")}, which is not an available choice. Select or enter it manually.`
        : "";
      const noDetailsMessage = !filled && !unsupportedValues.length
        ? `AI found no missing ${imagePurposeLabels[purpose]} details. Enter them manually or try another image.`
        : "";
      const finalMessage = [filledMessage, unsupportedMessage, noDetailsMessage].filter(Boolean).join(" ");
      const state = filled || unsupportedValues.length ? "success" : "error";
      setImageStatus(finalMessage, state);
      finishImageProcessing(finalMessage, state);
    } catch (error) {
      const message = `Image analysis failed: ${error.message}`;
      setImageStatus(message, "error");
      finishImageProcessing(message, "error");
    }
  }

  let cameraStream = null;
  let cameraCapture = null;
  let cameraRequestId = 0;
  const cameraDialog = $("#cameraDialog");
  const cameraPreview = $("#cameraPreview");
  const cameraStatus = $("#cameraStatus");
  const stopCamera = () => {
    cameraRequestId += 1;
    cameraStream?.getTracks().forEach(track => track.stop());
    cameraStream = null;
    cameraPreview.srcObject = null;
    cameraCapture = null;
    $("#takeCameraPhoto").disabled = true;
  };
  async function openCameraCapture(capture) {
    const form = $("#assetForm");
    const fields = fieldsForImagePurpose(capture.purpose);
    if (!fields.some(([fieldName]) => !form.elements[fieldName].value.trim())) {
      setImageStatus(`The ${imagePurposeLabels[capture.purpose]} are already entered; no values were changed.`, "success");
      return;
    }
    cameraCapture = capture;
    $("#cameraTitle").textContent = `Capture ${capture.label}`;
    cameraStatus.textContent = "";
    $("#takeCameraPhoto").disabled = true;
    cameraDialog.showModal();
    const requestId = ++cameraRequestId;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera access requires a supported browser and a secure connection (HTTPS).");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      if (requestId !== cameraRequestId || !cameraDialog.open) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      cameraStream = stream;
      cameraPreview.srcObject = stream;
      await cameraPreview.play();
      if (requestId === cameraRequestId) $("#takeCameraPhoto").disabled = false;
    } catch (error) {
      if (requestId !== cameraRequestId) return;
      cameraStream?.getTracks().forEach(track => track.stop());
      cameraStream = null;
      cameraPreview.srcObject = null;
      cameraStatus.textContent = `Unable to open the camera: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  async function takeCameraPhoto() {
    if (!cameraCapture || !cameraStream || !cameraPreview.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = cameraPreview.videoWidth;
    canvas.height = cameraPreview.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      cameraStatus.textContent = "Could not capture the camera image. Please try again.";
      return;
    }
    context.drawImage(cameraPreview, 0, 0, canvas.width, canvas.height);
    const capture = cameraCapture;
    $("#takeCameraPhoto").disabled = true;
    let image;
    try {
      image = await new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not capture the camera image.")), "image/jpeg", 0.9);
      });
    } catch (error) {
      cameraStatus.textContent = error instanceof Error ? error.message : String(error);
      $("#takeCameraPhoto").disabled = false;
      return;
    }
    if (!cameraDialog.open || cameraCapture !== capture) return;
    stopCamera();
    cameraDialog.close();
    await readCapturedFile(image, capture.purpose);
  }

  const captureDeviceName = () => openCameraCapture({
    purpose: "device",
    label: "device name"
  });
  const captureImei1 = () => openCameraCapture({
    purpose: "imei",
    label: "IMEI 1"
  });
  const captureWarrantyExpiry = () => openCameraCapture({
    purpose: "warranty",
    label: "warranty expiry"
  });

  function setPurchaseFromExpiry() {
    const expiry = $("#assetForm").elements.warranty_expiry.value;
    if (!expiry) return;
    const [year, month, day] = expiry.split("-");
    const purchaseDay = month === "02" && day === "29" ? "28" : day;
    $("#assetForm").elements.purchase_date.value = `${Number(year) - 1}-${month}-${purchaseDay}`;
    refreshAssetForm();
  }

  async function submitAsset(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    data.branch_id = Number(data.branch_id);
    data.asset_type_id = Number(data.asset_type_id);
    const typeName = form.elements.asset_type_id.selectedOptions[0]?.textContent || "";
    const laptop = isLaptopType(typeName);
    if (!data.asset_name || !data.asset_name.trim()) {
      notify("Enter the device name before saving.", true);
      return;
    }
    data.DateOfDamage = data.DateOfDamage || null;
    data.what_damaged = data.what_damaged || null;
    if (laptop) {
      data.ram = data.ram.trim() || null;
      data.rom = data.rom.trim() || null;
      Object.assign(data, {
        imei1: null,
        imei2: null,
        sim_holder: "NO SIM",
        sim_number: null,
        purchase_date: null,
        warranty_expiry: null,
        quality: "NA",
        current_status: data.current_status
      });
    } else {
      data.imei2 = data.imei2 || null;
      data.sim_number = data.sim_number.trim() || null;
      data.warranty_expiry = data.warranty_expiry || null;
      if (data.sim_holder === "NO SIM") {
        data.sim_number = null;
      } else if (!data.sim_number) {
        notify("Enter the SIM number for the selected SIM holder.", true);
        return;
      }
      if (/MOBILE|PHONE/i.test(typeName) && (!luhnOk(data.imei1) || (data.imei2 && !luhnOk(data.imei2)))) { notify("IMEI is not valid. It must be 15 digits exactly as shown on the phone.", true); return; }
    }
    if (["DAMAGED_USABLE", "DAMAGED"].includes(data.current_status) && (!data.DateOfDamage || !data.what_damaged)) { notify("Fill in the damaged part and the damaged since date.", true); return; }
    const submittedImeis = [data.imei1, data.imei2]
      .map(value => String(value || "").trim().toUpperCase())
      .filter(Boolean);
    if (new Set(submittedImeis).size !== submittedImeis.length) {
      notify("IMEI 1 and IMEI 2 must be different.", true);
      return;
    }
    const existingImeis = new Set(
      assets.flatMap(asset => [asset.imei1, asset.imei2])
        .map(value => String(value || "").trim().toUpperCase())
        .filter(Boolean)
    );
    if (submittedImeis.some(imei => existingImeis.has(imei))) {
      notify("This IMEI or serial number is already in the ledger.", true);
      return;
    }
    if (!laptop) data.quality = computeGrade(form);
    if (!data.quality) { notify("Fill in purchase date, RAM and ROM first.", true); return; }
    if (data.current_status === "WORKING") { data.DateOfDamage = null; data.what_damaged = null; }
    if (!data.current_status) delete data.current_status;
    try {
      const result = await request("/asset/add", { method: "POST", body: JSON.stringify(data) });
      form.reset();
      refreshAssetForm();
      $("#assetDialog").close();
      notify(result.message || "Asset added successfully.");
      await loadAssets();
    } catch (error) {
      notify(error.message, true);
    }
  }

  async function submitUser(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const data = Object.fromEntries(new FormData(form));
    data.User_name = data.username;
    data.branch_id = Number(data.branch);
    delete data.username;
    delete data.branch;
    button.disabled = true;
    try {
      await request("/user/add", { method: "POST", body: JSON.stringify(data) });
      form.reset();
      notify(`User ${data.User_name} was saved to the database.`);
      await loadUsers();
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = branches.length === 0;
    }
  }

  function renderUsers(users) {
    const body = $("#userRows");
    body.replaceChildren();
    for (const user of users) {
      const row = document.createElement("tr");
      const branchCell = document.createElement("td");
      branchCell.textContent = user.branch_name;
      const usernameCell = document.createElement("td");
      usernameCell.textContent = user.username;
      const passwordCell = document.createElement("td");
      const passwordInput = document.createElement("input");
      passwordInput.type = "password";
      passwordInput.minLength = 8;
      passwordInput.maxLength = 128;
      passwordInput.required = true;
      passwordInput.autocomplete = "new-password";
      passwordInput.placeholder = "8+ characters";
      passwordInput.setAttribute("aria-label", `New password for ${user.username}`);
      passwordCell.append(passwordInput);
      const actionCell = document.createElement("td");
      const actions = document.createElement("div");
      actions.className = "row";
      const updateButton = document.createElement("button");
      updateButton.type = "button";
      updateButton.className = "primary";
      updateButton.textContent = "Update password";
      updateButton.addEventListener("click", () => updateBranchUserPassword(
        user.id,
        user.username,
        passwordInput,
        updateButton
      ));
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "danger";
      deleteButton.textContent = "Delete";
      deleteButton.addEventListener("click", () => deleteBranchUser(user, deleteButton));
      actions.append(updateButton, deleteButton);
      actionCell.append(actions);
      row.append(branchCell, usernameCell, passwordCell, actionCell);
      body.append(row);
    }
    $("#userListEmpty").classList.toggle("hidden", users.length > 0);
    $("#userListEmpty").textContent = "No branch users found.";
  }

  async function loadUsers() {
    try {
      const users = await request("/user/list");
      if (
        !Array.isArray(users) ||
        users.some(user =>
          !user ||
          !Number.isSafeInteger(user.id) ||
          user.id < 1 ||
          typeof user.username !== "string" ||
          !Number.isSafeInteger(user.branch_id) ||
          user.branch_id < 1 ||
          typeof user.branch_name !== "string"
        )
      ) {
        throw new Error("The branch-user list response was invalid.");
      }
      renderUsers(users);
      return true;
    } catch (error) {
      $("#userRows").replaceChildren();
      $("#userListEmpty").textContent = `Could not load branch users: ${error.message}`;
      $("#userListEmpty").classList.remove("hidden");
      notify(error.message, true);
      return false;
    }
  }

  async function updateBranchUserPassword(userId, username, input, button) {
    const password = input.value;
    if (password.length < 8 || password.length > 128) {
      notify("Enter a new password with 8 to 128 characters.", true);
      input.focus();
      return;
    }
    button.disabled = true;
    try {
      const result = await request("/user/password", {
        method: "PUT",
        body: JSON.stringify({ user_id: userId, password })
      });
      if (!result || result.message !== "Password updated successfully") {
        throw new Error("The password update response was invalid.");
      }
      input.value = "";
      notify(`Password updated for ${username}.`);
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  async function deleteBranchUser(user, button) {
    const confirmed = window.confirm(
      `Delete the login account for ${user.username} (${user.branch_name})? Their assets will remain in the ledger.`
    );
    if (!confirmed) return;

    button.disabled = true;
    try {
      const result = await request("/user/delete", {
        method: "DELETE",
        body: JSON.stringify({
          User_name: user.username,
          branch_id: user.branch_id,
          user_id: user.id
        })
      });
      if (!result || result.message !== "User deleted successfully") {
        throw new Error("The user deletion response was invalid.");
      }
      notify(`Deleted user ${user.username} from ${user.branch_name}.`);
      await loadUsers();
    } catch (error) {
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  }

  function selectView(view) {
    if (!currentUser || (!currentUser.is_admin && view !== "assets")) {
      notify(
        currentUser ? "Branch users can only access the Assets tab." : "Sign in required.",
        true
      );
      return;
    }
    activeView = view;
    $$("#navigation button").forEach(button => {
      if (button.dataset.view === view) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    $$("[data-panel]").forEach(panel => panel.classList.toggle("hidden", panel.dataset.panel !== view));
    if (view === "assets") {
      clearAppNotice();
      loadAssets();
    }
    if (view === "users") loadUsers();
    if (view === "report") {
      if (assets.length) renderReport();
      else loadAssets();
    }
    if (view === "users" && !branches.length) {
      notify("No branches are available. Add a branch in Settings first.", true);
    }
  }

  $("#loginForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await request("/user/login", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(form)))
      });
      if (!result || !result.access_token) throw new Error("The login response did not include an access token.");
      sessionStorage.setItem(tokenKey, result.access_token);
      await loadCurrentUser();
      form.reset();
      showApp();
      await loadAssets();
      await loadCatalogs();
    } catch (error) {
      sessionStorage.removeItem(tokenKey);
      currentUser = null;
      showLogin();
      notify(error.message, true);
    } finally {
      button.disabled = false;
    }
  });

  $("#navigation").addEventListener("click", event => {
    const button = event.target.closest("button[data-view]");
    if (button) selectView(button.dataset.view);
  });
  document.addEventListener("click", () => {
    $$(".table-filter-menu").forEach(menu => menu.classList.add("hidden"));
  });
  $("#branchAssetCountBranch").addEventListener("change", renderBranchAssetCounts);
  $("#assetForm").addEventListener("submit", submitAsset);
  $("#userForm").addEventListener("submit", submitUser);
  $("#refreshUsers").addEventListener("click", loadUsers);
  $("#branchForm").addEventListener("submit", event => submitCatalogEntry(event, "/branch/add", "branch_name"));
  $("#typeForm").addEventListener("submit", event => submitCatalogEntry(event, "/asset-type/add", "type_name"));
  $("#assetSearch").addEventListener("input", renderAssets);
  $("#refreshAssets").addEventListener("click", loadAssets);
  $("#refreshReport").addEventListener("click", loadAssets);
  $("#refreshCatalogs").addEventListener("click", loadCatalogs);
  $("#downloadReport").addEventListener("click", downloadReport);
  $("#openAssetForm").addEventListener("click", () => { refreshAssetForm(); $("#assetDialog").showModal(); });
  $("#assetForm").addEventListener("input", refreshAssetForm);
  $("#assetForm").addEventListener("change", refreshAssetForm);
  $("#captureDeviceName").addEventListener("click", captureDeviceName);
  $("#captureImei1").addEventListener("click", captureImei1);
  $("#captureWarranty").addEventListener("click", captureWarrantyExpiry);
  $("#takeCameraPhoto").addEventListener("click", takeCameraPhoto);
  $("#closeCamera").addEventListener("click", () => cameraDialog.close());
  cameraDialog.addEventListener("close", stopCamera);
  imageProcessingDialog.addEventListener("cancel", event => event.preventDefault());
  $("#closeImageProcessing").addEventListener("click", () => imageProcessingDialog.close());
  $("#assetForm").elements.warranty_expiry.addEventListener("change", setPurchaseFromExpiry);
  $("#openSettingsForBranch").addEventListener("click", () => selectView("settings"));
  $$("[data-close]").forEach(button => button.addEventListener("click", () => $(`#${button.dataset.close}`).close()));

  $("#logoutButton").addEventListener("click", logout);
  $("#branchLogoutButton").addEventListener("click", logout);
  $("#branchForm [name='branch_name']").addEventListener("input", uppercaseInput);
  $("#typeForm [name='type_name']").addEventListener("input", uppercaseInput);

  drawOptions();
  if (sessionStorage.getItem(tokenKey)) {
    (async () => {
      try {
        await loadCurrentUser();
        showApp();
        await loadAssets();
        await loadCatalogs();
      } catch (error) {
        sessionStorage.removeItem(tokenKey);
        currentUser = null;
        showLogin();
        notify(error.message, true);
      }
    })();
  } else {
    showLogin();
  }
})();