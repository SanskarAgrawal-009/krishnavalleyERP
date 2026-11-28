import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { projectService } from '../../services/projectService.js';
import { ManualProjectModal } from '../../components/manual/ManualProjectModal.jsx';
import { ManualBuildingModal } from '../../components/manual/ManualBuildingModal.jsx';
import { ManualFloorModal } from '../../components/manual/ManualFloorModal.jsx';
import { ManualFlatModal } from '../../components/manual/ManualFlatModal.jsx';
import { ImportFlatsModal } from '../../components/inventory/ImportFlatsModal.jsx';
import { FlatDetailModal } from '../../components/inventory/FlatDetailModal.jsx';
import { StatusBadge } from '../../components/common/StatusBadge.jsx';
import { TableSkeleton, CardGridSkeleton } from '../../components/common/SkeletonLoader.jsx';
import { EmptyState } from '../../components/common/EmptyState.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';

import {
  Building2,
  Home,
  Plus,
  MapPin,
  Layers,
  ChevronRight,
  Edit,
  Trash2,
  RefreshCw,
  ArrowRight,
  Filter,
  Search,
  X,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  CheckSquare,
  Square,
  Repeat,
  RotateCcw,
  BarChart3,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  PieChart,
  ShieldCheck,
  Users
} from 'lucide-react';

export const PropertyInventoryPage = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const viewParam = searchParams.get('view');

  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingFlats, setLoadingFlats] = useState(false);
  const toast = useToast();
  const { user, isSuperAdmin, hasPermission } = useAuth();
  const canCreate = isSuperAdmin || hasPermission('inventory:create') || hasPermission('inventory:manage');
  const canEdit = isSuperAdmin || hasPermission('inventory:edit') || hasPermission('inventory:manage');
  const canDelete = isSuperAdmin || hasPermission('inventory:manage');

  // Hierarchy Selection State
  const [selectedProject, setSelectedProject] = useState(null);
  const [selectedBuilding, setSelectedBuilding] = useState(null);
  const [flats, setFlats] = useState([]);

  // Flat Filter States
  const [availabilityFilter, setAvailabilityFilter] = useState('all'); // 'all' | 'available' | 'sold' | 'hold'
  const [floorFilter, setFloorFilter] = useState('all');
  const [bhkFilter, setBhkFilter] = useState('all');
  const [flatSearchQuery, setFlatSearchQuery] = useState('');

  // Modals
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState(null);
  const [isBuildingModalOpen, setIsBuildingModalOpen] = useState(false);
  const [isFloorModalOpen, setIsFloorModalOpen] = useState(false);
  const [isFlatModalOpen, setIsFlatModalOpen] = useState(false);
  const [editingFlat, setEditingFlat] = useState(null);
  const [selectedFlatForDetail, setSelectedFlatForDetail] = useState(null);
  const [isFlatDetailOpen, setIsFlatDetailOpen] = useState(false);
  const [isImportFlatsModalOpen, setIsImportFlatsModalOpen] = useState(false);
  const [selectedFlatIds, setSelectedFlatIds] = useState([]);

  // Project & Tower Inventory View & Accordion states
  const [expandedProjectIds, setExpandedProjectIds] = useState([]);
  const [tier1ViewMode, setTier1ViewMode] = useState('grid'); // 'grid' | 'matrix'

  const handleToggleExpandProject = (projId, e) => {
    if (e) e.stopPropagation();
    setExpandedProjectIds((prev) =>
      prev.includes(projId) ? prev.filter((id) => id !== projId) : [...prev, projId]
    );
  };

  // Toggle Flat Selection
  const handleToggleSelectFlat = (flatId, e) => {
    if (e) e.stopPropagation();
    setSelectedFlatIds((prev) =>
      prev.includes(flatId) ? prev.filter((id) => id !== flatId) : [...prev, flatId]
    );
  };

  const handleSelectAllVisible = () => {
    const visibleIds = filteredFlats.map((f) => f._id || f.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedFlatIds.includes(id));
    if (allSelected) {
      setSelectedFlatIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedFlatIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleClearSelection = () => {
    setSelectedFlatIds([]);
  };

  // Fetch Projects
  const fetchProjects = async () => {
    setLoading(true);
    try {
      const res = await projectService.getProjects();
      if (res.data) {
        setProjects(res.data);
        if (selectedProject) {
          const updatedProj = res.data.find((p) => p._id === selectedProject._id || p.id === selectedProject.id);
          if (updatedProj) {
            setSelectedProject(updatedProj);
            if (selectedBuilding) {
              const updatedBld = updatedProj.buildings?.find((b) => b._id === selectedBuilding._id || b.id === selectedBuilding.id);
              if (updatedBld) setSelectedBuilding(updatedBld);
            }
          }
        }
      }
    } catch (error) {
      console.error('Error loading projects:', error);
    } finally {
      setLoading(false);
    }
  };

  // Sync with URL parameters
  useEffect(() => {
    if (projects.length > 0) {
      if (viewParam === 'projects' || (!viewParam && !selectedProject)) {
        setSelectedProject(null);
        setSelectedBuilding(null);
      } else if (viewParam === 'buildings') {
        const proj = selectedProject || projects[0];
        setSelectedProject(proj);
        setSelectedBuilding(null);
      } else if (viewParam === 'flats') {
        const proj = selectedProject || projects[0];
        setSelectedProject(proj);
        if (proj.buildings && proj.buildings.length > 0) {
          const bld = (selectedBuilding && proj.buildings.find(b => (b._id === selectedBuilding._id || b.id === selectedBuilding.id))) || proj.buildings[0];
          setSelectedBuilding(bld);
        }
      }
    }
  }, [viewParam, projects]);

  // Fetch Flats when building is selected
  const fetchFlats = async () => {
    if (!selectedBuilding || !selectedProject) return;
    setLoadingFlats(true);
    try {
      const pId = selectedProject._id || selectedProject.id;
      const bId = selectedBuilding._id || selectedBuilding.id;
      const res = await projectService.getFlats({ projectId: pId, buildingId: bId });
      if (res.data) setFlats(res.data);
    } catch (error) {
      console.error('Error loading flats:', error);
      toast.error('Failed to load flats for this building.');
    } finally {
      setLoadingFlats(false);
    }
  };

  // Reset flat filters when selected building changes
  useEffect(() => {
    setAvailabilityFilter('all');
    setFloorFilter('all');
    setBhkFilter('all');
    setFlatSearchQuery('');
  }, [selectedBuilding]);

  // Flat Availability Counts
  const availableCount = flats.filter(f => (f.status || '').toLowerCase() === 'available').length;
  const soldCount = flats.filter(f => (f.status || '').toLowerCase() !== 'available' && !['hold', 'booked', 'on_hold', 'pending'].includes((f.status || '').toLowerCase())).length;
  const holdCount = flats.filter(f => ['hold', 'booked', 'on_hold', 'pending'].includes((f.status || '').toLowerCase())).length;

  const resolveFlatFloor = (flat) => {
    const s = String(flat?.flatNumber || '').trim();
    const digits = s.replace(/\D/g, '');
    let derived = 0;
    if (/^G/i.test(s) || /ground/i.test(s)) derived = 0;
    else if (digits.startsWith('0') && digits.length <= 3) derived = 0;
    else if (digits.length >= 3) derived = parseInt(digits.slice(0, -2), 10) || 0;
    if (flat?.floor !== undefined && flat?.floor !== null && !isNaN(Number(flat.floor))) {
      const dbFl = Number(flat.floor);
      return (dbFl === 0 && derived > 0) ? derived : dbFl;
    }
    return derived;
  };

  const uniqueFloors = Array.from(new Set(flats.map(f => resolveFlatFloor(f)).filter(f => f !== undefined && f !== null))).sort((a, b) => a - b);
  const standardBhkOptions = ['1BHK', '2BHK', '3BHK', '4BHK', 'Service Apartment', 'Studio', 'Penthouse', 'Villa', 'Commercial'];
  const uniqueBhkTypes = Array.from(new Set([...standardBhkOptions, ...flats.map(f => f.bhkType).filter(Boolean)]));

  // DSA Memoization Optimization (O(N) filtered only on filter state change)
  const filteredFlats = useMemo(() => {
    return flats.filter((flat) => {
      const status = (flat.status || '').toLowerCase();
      if (availabilityFilter === 'available' && status !== 'available') return false;
      if (availabilityFilter === 'sold' && (status === 'available' || ['hold', 'booked', 'on_hold', 'pending'].includes(status))) return false;
      if (availabilityFilter === 'hold' && !['hold', 'booked', 'on_hold', 'pending'].includes(status)) return false;

      if (floorFilter !== 'all' && String(resolveFlatFloor(flat)) !== String(floorFilter)) return false;
      if (bhkFilter !== 'all' && (flat.bhkType || '').toLowerCase() !== bhkFilter.toLowerCase()) return false;
      if (flatSearchQuery.trim() && !flat.flatNumber?.toLowerCase().includes(flatSearchQuery.trim().toLowerCase())) return false;

      return true;
    });
  }, [flats, availabilityFilter, floorFilter, bhkFilter, flatSearchQuery]);

  // DSA O(1) Set lookup for flat selection
  const selectedFlatIdSet = useMemo(() => new Set(selectedFlatIds), [selectedFlatIds]);

  const hasActiveFilters = availabilityFilter !== 'all' || floorFilter !== 'all' || bhkFilter !== 'all' || flatSearchQuery.trim() !== '';

  const resetFlatFilters = () => {
    setAvailabilityFilter('all');
    setFloorFilter('all');
    setBhkFilter('all');
    setFlatSearchQuery('');
  };

  // Portfolio-wide aggregation across all projects and towers
  const portfolioStats = useMemo(() => {
    let totalUnits = 0;
    let totalVacancies = 0;
    let totalReserved = 0;
    let totalOccupied = 0;
    let totalTowers = 0;

    projects.forEach((proj) => {
      totalUnits += proj.stats?.total || 0;
      totalVacancies += proj.stats?.available || 0;
      totalReserved += proj.stats?.reserved || 0;
      totalOccupied += proj.stats?.occupied || 0;
      totalTowers += (proj.buildings || []).length;
    });

    const occupancyRate = totalUnits > 0 ? Math.round((totalOccupied / totalUnits) * 100) : 0;
    const vacancyRate = totalUnits > 0 ? Math.round((totalVacancies / totalUnits) * 100) : 0;
    const reservedRate = totalUnits > 0 ? Math.round((totalReserved / totalUnits) * 100) : 0;

    return {
      totalProjects: projects.length,
      totalTowers,
      totalUnits,
      totalVacancies,
      totalReserved,
      totalOccupied,
      occupancyRate,
      vacancyRate,
      reservedRate
    };
  }, [projects]);

  // Flatten all towers across all projects for cross-tower matrix view
  const allTowersList = useMemo(() => {
    const list = [];
    projects.forEach((proj) => {
      (proj.buildings || []).forEach((bld) => {
        list.push({
          project: proj,
          building: bld,
          stats: bld.stats || {
            total: 0,
            available: 0,
            reserved: 0,
            occupied: 0,
            occupancyRate: 0,
            vacancyRate: 0,
            reservedRate: 0
          }
        });
      });
    });
    return list;
  }, [projects]);

  // Multi-Color Segmented Occupancy Bar Renderer
  const renderSegmentedBar = (available = 0, reserved = 0, occupied = 0, total = 0, height = 8) => {
    if (!total || total === 0) {
      return (
        <div style={{ height: `${height}px`, width: '100%', background: '#e2e8f0', borderRadius: '4px' }} />
      );
    }
    const occPct = (occupied / total) * 100;
    const resPct = (reserved / total) * 100;
    const vacPct = (available / total) * 100;

    return (
      <div
        style={{
          display: 'flex',
          width: '100%',
          height: `${height}px`,
          borderRadius: '4px',
          overflow: 'hidden',
          background: '#f1f5f9'
        }}
        title={`Occupied: ${occupied} (${Math.round(occPct)}%) | Reserved: ${reserved} (${Math.round(resPct)}%) | Vacancies: ${available} (${Math.round(vacPct)}%)`}
      >
        {occPct > 0 && (
          <div style={{ width: `${occPct}%`, background: '#17652f', transition: 'width 0.3s' }} />
        )}
        {resPct > 0 && (
          <div style={{ width: `${resPct}%`, background: '#475569', transition: 'width 0.3s' }} />
        )}
        {vacPct > 0 && (
          <div style={{ width: `${vacPct}%`, background: '#17652f', transition: 'width 0.3s' }} />
        )}
      </div>
    );
  };

  useEffect(() => {
    fetchProjects();
  }, []);

  useEffect(() => {
    if (selectedBuilding) {
      fetchFlats();
    } else {
      setFlats([]);
    }
  }, [selectedBuilding]);

  // Project CRUD Handlers
  const handleSaveProject = async (data) => {
    try {
      if (editingProject) {
        const id = editingProject._id || editingProject.id;
        await projectService.updateProject(id, data);
      } else {
        await projectService.createProject(data);
      }
      setIsProjectModalOpen(false);
      setEditingProject(null);
      fetchProjects();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteProject = async (proj) => {
    if (window.confirm(`Are you sure you want to delete project "${proj.projectName}"?`)) {
      try {
        const id = proj._id || proj.id;
        await projectService.deleteProject(id);
        if (selectedProject && (selectedProject._id === id || selectedProject.id === id)) {
          setSelectedProject(null);
          setSelectedBuilding(null);
        }
        fetchProjects();
      } catch (err) {
        alert(err.message);
      }
    }
  };

  // Building CRUD Handlers
  const handleAddBuilding = async (data) => {
    try {
      const pId = selectedProject._id || selectedProject.id;
      await projectService.addBuilding(pId, data);
      setIsBuildingModalOpen(false);
      fetchProjects();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteBuilding = async (bld) => {
    if (window.confirm(`Are you sure you want to delete building "${bld.buildingName}"?`)) {
      try {
        const pId = selectedProject._id || selectedProject.id;
        const bId = bld._id || bld.id;
        await projectService.deleteBuilding(pId, bId);
        if (selectedBuilding && (selectedBuilding._id === bId || selectedBuilding.id === bId)) {
          setSelectedBuilding(null);
        }
        fetchProjects();
      } catch (err) {
        alert(err.message);
      }
    }
  };

  // Floor CRUD Handler
  const handleAddFloor = async (data) => {
    try {
      const pId = selectedProject._id || selectedProject.id;
      const bId = selectedBuilding._id || selectedBuilding.id;
      await projectService.addFloor(pId, bId, data);
      setIsFloorModalOpen(false);
      await fetchProjects();
      await fetchFlats();
    } catch (err) {
      alert(err.message || 'Failed to add floor');
    }
  };

  // Flat CRUD Handlers
  const handleSaveFlat = async (data) => {
    try {
      if (editingFlat) {
        const fId = editingFlat._id || editingFlat.id;
        await projectService.updateFlat(fId, data);
      } else {
        await projectService.createFlat(data);
      }
      setIsFlatModalOpen(false);
      setEditingFlat(null);
      fetchFlats();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteFlat = async (flat) => {
    if (window.confirm(`Are you sure you want to delete flat "${flat.flatNumber}"? This will permanently remove its sales allotment, payment records, and rental contract.`)) {
      try {
        const fId = flat._id || flat.id;
        const res = await projectService.deleteFlat(fId);
        fetchFlats();
        fetchProjects();
      } catch (err) {
        alert(err.message);
      }
    }
  };

  const handleBulkDeleteSelected = async () => {
    if (selectedFlatIds.length === 0) return;
    if (window.confirm(`Are you sure you want to delete ${selectedFlatIds.length} selected unit(s)? This will also permanently delete all associated sales allotments, agreements, and rental contracts.`)) {
      try {
        const res = await projectService.bulkDeleteFlats(selectedFlatIds);
        setSelectedFlatIds([]);
        fetchFlats();
        fetchProjects();
      } catch (err) {
        alert(err.message);
      }
    }
  };

  const handleWipeAllFlats = async () => {
    if (window.confirm('Are you sure you want to wipe ALL flats and all sales/rental contracts from the database?')) {
      try {
        const res = await projectService.deleteAllFlats();
        setSelectedFlatIds([]);
        fetchFlats();
        fetchProjects();
      } catch (err) {
        alert(err.message);
      }
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* Header Banner */}
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div>
          <h2 style={{ fontFamily: 'var(--font-serif, "Newsreader", "Lora", serif)', fontSize: '1.85rem', fontWeight: 600, color: '#1f2937', letterSpacing: '-0.015em' }}>
            Property inventory
          </h2>
          <p className="font-body-md" style={{ color: '#596372', marginTop: '2px', fontWeight: 400 }}>
            View projects, buildings, and unit availability.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {canDelete && (
            <button
              onClick={handleWipeAllFlats}
              title="Wipe all flats, sales, and rentals"
              style={{
                background: '#ffffff',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                padding: '8px 14px',
                borderRadius: '8px',
                cursor: 'pointer',
                fontSize: '0.82rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <Trash2 size={14} /> Wipe inventory
            </button>
          )}

          <button
            onClick={fetchProjects}
            title="Refresh inventory"
            style={{
              background: '#ffffff',
              border: '1px solid #e8e6df',
              color: '#596372',
              padding: '8px 14px',
              borderRadius: '8px',
              cursor: 'pointer',
              fontSize: '0.82rem',
              fontWeight: '600',
              display: 'flex',
              alignItems: 'center',
              gap: '6px'
            }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh
          </button>
        </div>
      </div>

      {/* Breadcrumb Navigation Trail */}
      <div className="g-card" style={{
        padding: '14px 20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '12px'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.875rem' }}>
          <button
            onClick={() => {
              setSelectedProject(null);
              setSelectedBuilding(null);
            }}
            style={{
              background: !selectedProject ? '#e8f2e5' : 'transparent',
              color: !selectedProject ? '#17652f' : '#596372',
              fontWeight: !selectedProject ? '700' : '500',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
              border: 'none',
              padding: '5px 10px',
              borderRadius: '6px'
            }}
          >
            <Building2 size={16} color="#17652f" />
            All Projects ({projects.length})
          </button>

          {selectedProject && (
            <>
              <ChevronRight size={14} color="#8e95a0" />
              <button
                onClick={() => setSelectedBuilding(null)}
                style={{
                  background: !selectedBuilding ? '#e8f2e5' : 'transparent',
                  color: !selectedBuilding ? '#17652f' : '#596372',
                  fontWeight: !selectedBuilding ? '700' : '500',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '6px',
                  cursor: 'pointer',
                  border: 'none'
                }}
              >
                <Layers size={15} color="#17652f" />
                {selectedProject.projectName} ({selectedProject.projectCode})
              </button>
            </>
          )}

          {selectedBuilding && (
            <>
              <ChevronRight size={14} color="#8e95a0" />
              <span
                style={{
                  background: '#e8f2e5',
                  color: '#17652f',
                  fontWeight: '700',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '5px 10px',
                  borderRadius: '6px'
                }}
              >
                <Home size={15} />
                {selectedBuilding.buildingName} ({selectedBuilding.buildingCode})
              </span>
            </>
          )}
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {canCreate && (
            <button
              onClick={() => { setEditingProject(null); setIsProjectModalOpen(true); }}
              style={{
                background: '#17652f',
                color: '#ffffff',
                padding: '8px 14px',
                borderRadius: '6px',
                fontSize: '0.82rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
                border: 'none',
              }}
            >
              <Plus size={15} /> Add project
            </button>
          )}

          {canCreate && selectedProject && (
            <button
              onClick={() => setIsBuildingModalOpen(true)}
              style={{
                background: '#ffffff',
                border: '1px solid #e8e6df',
                color: '#17652f',
                padding: '8px 14px',
                borderRadius: '6px',
                fontSize: '0.82rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
            >
              <Plus size={15} /> Add building
            </button>
          )}

          {canCreate && selectedBuilding && (
            <button
              onClick={() => setIsFloorModalOpen(true)}
              style={{
                background: '#ffffff',
                border: '1px solid #e8e6df',
                color: '#17652f',
                padding: '8px 14px',
                borderRadius: '6px',
                fontSize: '0.82rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer'
              }}
            >
              <Plus size={15} /> Add floor
            </button>
          )}

          {canCreate && selectedBuilding && (
            <button
              onClick={() => { setEditingFlat(null); setIsFlatModalOpen(true); }}
              style={{
                background: '#17652f',
                color: '#ffffff',
                padding: '8px 14px',
                borderRadius: '6px',
                fontSize: '0.82rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
                border: 'none'
              }}
            >
              <Plus size={15} /> Add flat
            </button>
          )}

          {canCreate && selectedBuilding && (
            <button
              onClick={() => setIsImportFlatsModalOpen(true)}
              style={{
                background: '#17652f',
                color: '#ffffff',
                padding: '8px 14px',
                borderRadius: '6px',
                fontSize: '0.82rem',
                fontWeight: '600',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                cursor: 'pointer',
                border: 'none',
              }}
            >
              <FileSpreadsheet size={15} /> Import flats
            </button>
          )}
        </div>
      </div>

      {/* TIER 1: ALL PROJECTS */}
      {!selectedProject && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          
          {/* Portfolio-Wide Inventory KPI Cards */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '14px'
          }}>
            {/* Card 1: Total Units */}
            <div className="g-card" style={{
              padding: '16px 20px',
              borderLeft: '4px solid #17652f',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.76rem', color: '#64748b', fontWeight: '600' }}>
                  Total units
                </span>
                <Building2 size={18} color="#17652f" />
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: '600', color: '#0f172a' }}>
                {portfolioStats.totalUnits}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                Across {portfolioStats.totalProjects} projects • {portfolioStats.totalTowers} towers
              </div>
            </div>

            {/* Card 2: Vacancies (Available) */}
            <div className="g-card" style={{
              padding: '16px 20px',
              borderLeft: '4px solid #17652f',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.76rem', color: '#17652f', fontWeight: '600' }}>
                  Available units
                </span>
                <span style={{ background: '#e8f2e5', color: '#17652f', padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: '600' }}>
                  {portfolioStats.vacancyRate}%
                </span>
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: '600', color: '#17652f' }}>
                {portfolioStats.totalVacancies}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                Ready for booking
              </div>
            </div>

            {/* Card 3: Reserved (On Hold) */}
            <div className="g-card" style={{
              padding: '16px 20px',
              borderLeft: '4px solid #475569',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.76rem', color: '#334155', fontWeight: '600' }}>
                  Reserved units
                </span>
                <span style={{ background: '#f1f5f9', color: '#334155', padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: '600' }}>
                  {portfolioStats.reservedRate}%
                </span>
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: '600', color: '#334155' }}>
                {portfolioStats.totalReserved}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                On hold
              </div>
            </div>

            {/* Card 4: Occupied (Sold / Booked) */}
            <div className="g-card" style={{
              padding: '16px 20px',
              borderLeft: '4px solid #17652f',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.76rem', color: '#17652f', fontWeight: '600' }}>
                  Occupied units
                </span>
                <span style={{ background: '#e8f2e5', color: '#17652f', padding: '2px 8px', borderRadius: '12px', fontSize: '0.72rem', fontWeight: '600' }}>
                  {portfolioStats.occupancyRate}%
                </span>
              </div>
              <div style={{ fontSize: '1.65rem', fontWeight: '600', color: '#17652f' }}>
                {portfolioStats.totalOccupied}
              </div>
              <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                Sold or in rental pool
              </div>
            </div>
          </div>

          {/* Multi-Color Portfolio Occupancy Bar */}
          <div className="g-card" style={{ padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.84rem', fontWeight: '600', color: '#0f172a' }}>
                <BarChart3 size={16} color="#17652f" />
                Unit distribution
              </div>
              {/* Legend */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', fontSize: '0.76rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <div style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#17652f' }} />
                  <span style={{ color: '#475569', fontWeight: '600' }}>Available ({portfolioStats.totalVacancies})</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <div style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#475569' }} />
                  <span style={{ color: '#475569', fontWeight: '600' }}>Reserved ({portfolioStats.totalReserved})</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <div style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#17652f' }} />
                  <span style={{ color: '#475569', fontWeight: '600' }}>Occupied ({portfolioStats.totalOccupied})</span>
                </div>
              </div>
            </div>
            {renderSegmentedBar(portfolioStats.totalVacancies, portfolioStats.totalReserved, portfolioStats.totalOccupied, portfolioStats.totalUnits, 10)}
          </div>

          {/* Tier 1 Header with View Switcher */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 style={{ fontSize: '1.2rem', fontWeight: '600', color: '#0f172a' }}>
                Projects ({projects.length})
              </h3>
              <p style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '2px' }}>
                Explore vacancy and occupancy status across projects and individual towers.
              </p>
            </div>

            {/* View Mode Switcher */}
            <div style={{
              display: 'flex',
              background: '#f1f5f9',
              padding: '3px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              gap: '4px'
            }}>
              <button
                type="button"
                onClick={() => setTier1ViewMode('grid')}
                style={{
                  padding: '6px 14px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  border: 'none',
                  background: tier1ViewMode === 'grid' ? '#ffffff' : 'transparent',
                  color: tier1ViewMode === 'grid' ? '#1e293b' : '#64748b',
                  boxShadow: tier1ViewMode === 'grid' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <Layers size={13} /> Project Cards
              </button>
              <button
                type="button"
                onClick={() => setTier1ViewMode('matrix')}
                style={{
                  padding: '6px 14px',
                  borderRadius: '6px',
                  fontSize: '0.78rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  border: 'none',
                  background: tier1ViewMode === 'matrix' ? '#ffffff' : 'transparent',
                  color: tier1ViewMode === 'matrix' ? '#1e293b' : '#64748b',
                  boxShadow: tier1ViewMode === 'matrix' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <BarChart3 size={13} /> Tower Occupancy Matrix
              </button>
            </div>
          </div>

          {loading ? (
            <CardGridSkeleton cards={3} height="220px" />
          ) : projects.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="No Projects Registered"
              description="Add your first real estate development project to start configuring buildings and flats."
              primaryAction={() => { setEditingProject(null); setIsProjectModalOpen(true); }}
              primaryActionLabel="Add First Project"
              primaryActionIcon={Plus}
            />
          ) : tier1ViewMode === 'matrix' ? (
            /* CROSS-TOWER COMPARATIVE MATRIX TABLE */
            <div className="g-card table-responsive" style={{ padding: '0', borderRadius: '12px', overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
              <table style={{ width: '100%', minWidth: '780px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.84rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                    <th style={{ padding: '14px 18px', fontWeight: '600', color: '#475569', fontSize: '0.74rem', textTransform: 'uppercase' }}>Project</th>
                    <th style={{ padding: '14px 16px', fontWeight: '600', color: '#475569', fontSize: '0.74rem', textTransform: 'uppercase' }}>Tower / Building</th>
                    <th style={{ padding: '14px 14px', fontWeight: '600', color: '#475569', fontSize: '0.74rem', textTransform: 'uppercase', textAlign: 'center' }}>Floors</th>
                    <th style={{ padding: '14px 14px', fontWeight: '600', color: '#475569', fontSize: '0.74rem', textTransform: 'uppercase', textAlign: 'center' }}>Total Units</th>
                    <th style={{ padding: '14px 16px', fontWeight: '600', color: '#17652f', fontSize: '0.74rem', textTransform: 'uppercase', textAlign: 'center' }}>Vacancies (Available)</th>
                    <th style={{ padding: '14px 16px', fontWeight: '600', color: '#334155', fontSize: '0.74rem', textTransform: 'uppercase', textAlign: 'center' }}>Reserved (On Hold)</th>
                    <th style={{ padding: '14px 16px', fontWeight: '600', color: '#17652f', fontSize: '0.74rem', textTransform: 'uppercase', textAlign: 'center' }}>Occupied (Sold)</th>
                    <th style={{ padding: '14px 16px', fontWeight: '600', color: '#475569', fontSize: '0.74rem', textTransform: 'uppercase', width: '22%' }}>Occupancy Ratio</th>
                    <th style={{ padding: '14px 18px', fontWeight: '600', color: '#475569', fontSize: '0.74rem', textTransform: 'uppercase', textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {allTowersList.map(({ project: p, building: b, stats: s }, tIdx) => (
                    <tr
                      key={`${p._id || p.id}_${b._id || b.id}_${tIdx}`}
                      style={{ borderBottom: '1px solid #f1f5f9', transition: 'background-color 0.15s ease' }}
                      onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = '#f8fafc'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                    >
                      <td style={{ padding: '14px 18px', verticalAlign: 'middle' }}>
                        <div style={{ fontWeight: '600', color: '#0f172a' }}>{p.projectName}</div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{p.projectCode} • {p.address?.city}</div>
                      </td>
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontWeight: '600', color: '#1e293b' }}>{b.buildingName}</span>
                          <span style={{ fontSize: '0.68rem', background: '#e0f2fe', color: '#0369a1', padding: '1px 5px', borderRadius: '4px', fontWeight: '700' }}>
                            {b.buildingCode}
                          </span>
                        </div>
                      </td>
                      <td style={{ padding: '14px 14px', textAlign: 'center', fontWeight: '700', color: '#475569' }}>
                        {b.numberOfFloors}
                      </td>
                      <td style={{ padding: '14px 14px', textAlign: 'center', fontWeight: '600', color: '#0f172a' }}>
                        {s.total}
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          background: '#e8f2e5',
                          color: '#17652f',
                          border: '1px solid #cde4c9',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontWeight: '600',
                          fontSize: '0.78rem'
                        }}>
                          {s.available} ({s.total > 0 ? Math.round((s.available / s.total) * 100) : 0}%)
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          background: '#f1f5f9',
                          color: '#334155',
                          border: '1px solid #cbd5e1',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontWeight: '600',
                          fontSize: '0.78rem'
                        }}>
                          {s.reserved} ({s.total > 0 ? Math.round((s.reserved / s.total) * 100) : 0}%)
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          background: '#e8f2e5',
                          color: '#17652f',
                          border: '1px solid #86c8a0',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontWeight: '600',
                          fontSize: '0.78rem'
                        }}>
                          {s.occupied} ({s.total > 0 ? Math.round((s.occupied / s.total) * 100) : 0}%)
                        </span>
                      </td>
                      <td style={{ padding: '14px 16px', verticalAlign: 'middle' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: '600', color: '#334155' }}>
                            <span>{s.occupancyRate}% Occupied</span>
                            <span>{s.total - s.occupied} Vacant/Held</span>
                          </div>
                          {renderSegmentedBar(s.available, s.reserved, s.occupied, s.total, 7)}
                        </div>
                      </td>
                      <td style={{ padding: '14px 18px', textAlign: 'right', verticalAlign: 'middle' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProject(p);
                            setSelectedBuilding(b);
                          }}
                          style={{
                            padding: '6px 12px',
                            background: '#e8f2e5',
                            color: '#17652f',
                            border: '1px solid #cde4c9',
                            borderRadius: '6px',
                            fontWeight: '700',
                            fontSize: '0.76rem',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px'
                          }}
                        >
                          View Flats <ArrowRight size={12} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            /* PROJECT CARDS GRID WITH INTEGRATED TOWER BREAKDOWN */
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '18px' }}>
              {projects.map((proj) => {
                const bldsCount = proj.buildings?.length || 0;
                const isExpanded = expandedProjectIds.includes(proj._id || proj.id);

                return (
                  <div
                    key={proj._id || proj.id}
                    className="g-card"
                    style={{
                      padding: '20px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '14px',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {/* Project Card Header */}
                    <div
                      onClick={() => {
                        setSelectedProject(proj);
                        setSelectedBuilding(null);
                      }}
                      style={{ cursor: 'pointer' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <h4 style={{ fontSize: '1.18rem', fontWeight: '600', color: '#0f172a' }}>{proj.projectName}</h4>
                            <span style={{ fontSize: '0.72rem', background: '#e8f2e5', padding: '2px 6px', borderRadius: '4px', color: '#17652f', fontWeight: '700' }}>
                              {proj.projectCode}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.78rem', color: '#64748b', marginTop: '4px' }}>
                            <MapPin size={13} color="#94a3b8" />
                            {proj.address?.city}, {proj.address?.state} • {bldsCount} Registered Towers
                          </div>
                        </div>
                        <StatusBadge status={proj.status} />
                      </div>
                    </div>

                    {/* Project Inventory Status Overview (Vacancies, Reserved, Occupied) */}
                    <div style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: '8px',
                      padding: '12px 14px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: '0.72rem', fontWeight: '600', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                          Project Inventory Status
                        </span>
                        <span style={{ fontSize: '0.74rem', fontWeight: '600', color: '#1e293b' }}>
                          {proj.stats?.total || 0} Units • {proj.stats?.occupancyRate || 0}% Occupied
                        </span>
                      </div>

                      {/* 3 Status Pills: Vacancies, Reserved, Occupied */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                        {/* Vacancies (Available) */}
                        <div style={{
                          background: '#e8f2e5',
                          border: '1px solid #e8f2e5',
                          borderRadius: '6px',
                          padding: '6px 8px',
                          textAlign: 'center'
                        }}>
                          <div style={{ fontSize: '0.64rem', fontWeight: '700', color: '#17652f', textTransform: 'uppercase' }}>
                            Vacancies
                          </div>
                          <div style={{ fontSize: '1.1rem', fontWeight: '600', color: '#17652f' }}>
                            {proj.stats?.available || 0}
                          </div>
                        </div>

                        {/* Reserved (On Hold) */}
                        <div style={{
                          background: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          padding: '6px 8px',
                          textAlign: 'center'
                        }}>
                          <div style={{ fontSize: '0.64rem', fontWeight: '700', color: '#334155', textTransform: 'uppercase' }}>
                            Reserved
                          </div>
                          <div style={{ fontSize: '1.1rem', fontWeight: '600', color: '#334155' }}>
                            {proj.stats?.reserved || 0}
                          </div>
                        </div>

                        {/* Occupied (Sold) */}
                        <div style={{
                          background: '#e8f2e5',
                          border: '1px solid #cde4c9',
                          borderRadius: '6px',
                          padding: '6px 8px',
                          textAlign: 'center'
                        }}>
                          <div style={{ fontSize: '0.64rem', fontWeight: '700', color: '#17652f', textTransform: 'uppercase' }}>
                            Occupied
                          </div>
                          <div style={{ fontSize: '1.1rem', fontWeight: '600', color: '#17652f' }}>
                            {proj.stats?.occupied || 0}
                          </div>
                        </div>
                      </div>

                      {/* Segmented Bar */}
                      {renderSegmentedBar(
                        proj.stats?.available || 0,
                        proj.stats?.reserved || 0,
                        proj.stats?.occupied || 0,
                        proj.stats?.total || 0,
                        6
                      )}
                    </div>

                    {/* Expandable Tower Breakdown Accordion */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <button
                        type="button"
                        onClick={(e) => handleToggleExpandProject(proj._id || proj.id, e)}
                        style={{
                          background: '#ffffff',
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          padding: '7px 10px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: '0.78rem',
                          fontWeight: '700',
                          color: '#334155',
                          cursor: 'pointer',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Layers size={14} color="#17652f" />
                          Tower Breakdown ({bldsCount} Towers)
                        </span>
                        {isExpanded ? (
                          <ChevronUp size={15} color="#64748b" />
                        ) : (
                          <ChevronDown size={15} color="#64748b" />
                        )}
                      </button>

                      {isExpanded && (
                        <div
                          style={{
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            borderRadius: '8px',
                            padding: '10px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px'
                          }}
                        >
                          {(proj.buildings || []).length === 0 ? (
                            <div style={{ fontSize: '0.74rem', color: '#64748b', textAlign: 'center', padding: '6px 0' }}>
                              No towers added to this project yet.
                            </div>
                          ) : (
                            (proj.buildings || []).map((bld) => (
                              <div
                                key={bld._id || bld.id}
                                style={{
                                  background: '#ffffff',
                                  border: '1px solid #e2e8f0',
                                  borderRadius: '6px',
                                  padding: '8px 10px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '6px'
                                }}
                              >
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                    <span style={{ fontWeight: '600', color: '#0f172a', fontSize: '0.82rem' }}>
                                      {bld.buildingName}
                                    </span>
                                    <span style={{ fontSize: '0.66rem', background: '#e0f2fe', color: '#0369a1', padding: '1px 5px', borderRadius: '3px', fontWeight: '700' }}>
                                      {bld.buildingCode}
                                    </span>
                                  </div>
                                  <span style={{ fontSize: '0.72rem', fontWeight: '700', color: '#64748b' }}>
                                    {bld.numberOfFloors} Floors • {bld.stats?.total || 0} Flats
                                  </span>
                                </div>

                                {/* Tower Mini Status Badges */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '0.72rem' }}>
                                  <span style={{ background: '#e8f2e5', color: '#17652f', padding: '1px 6px', borderRadius: '4px', fontWeight: '700' }}>
                                    {bld.stats?.available || 0} Vacant
                                  </span>
                                  <span style={{ background: '#f1f5f9', color: '#334155', padding: '1px 6px', borderRadius: '4px', fontWeight: '700' }}>
                                    {bld.stats?.reserved || 0} Reserved
                                  </span>
                                  <span style={{ background: '#e8f2e5', color: '#17652f', padding: '1px 6px', borderRadius: '4px', fontWeight: '700' }}>
                                    {bld.stats?.occupied || 0} Occupied
                                  </span>
                                  <span style={{ marginLeft: 'auto', fontWeight: '600', color: '#0f172a' }}>
                                    {bld.stats?.occupancyRate || 0}% Occupancy
                                  </span>
                                </div>

                                {renderSegmentedBar(
                                  bld.stats?.available || 0,
                                  bld.stats?.reserved || 0,
                                  bld.stats?.occupied || 0,
                                  bld.stats?.total || 0,
                                  5
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedProject(proj);
                                    setSelectedBuilding(bld);
                                  }}
                                  style={{
                                    marginTop: '2px',
                                    padding: '5px 8px',
                                    fontSize: '0.72rem',
                                    fontWeight: '700',
                                    color: '#17652f',
                                    background: '#e8f2e5',
                                    border: '1px solid #cde4c9',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '4px'
                                  }}
                                >
                                  View Tower Flats <ArrowRight size={11} />
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Card Footer Actions */}
                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderTop: '1px solid #dadce0',
                      paddingTop: '12px'
                    }}>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        {canEdit && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingProject(proj);
                              setIsProjectModalOpen(true);
                            }}
                            title="Edit Project"
                            style={{ background: '#f3f4f5', color: '#414754', padding: '6px 8px', borderRadius: '4px', cursor: 'pointer', border: '1px solid #dadce0' }}
                          >
                            <Edit size={13} />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteProject(proj);
                            }}
                            title="Delete Project"
                            style={{ background: '#f1f5f9', color: '#0f172a', padding: '6px 8px', borderRadius: '4px', cursor: 'pointer', border: '1px solid #f1f5f9' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setSelectedProject(proj);
                          setSelectedBuilding(null);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          fontSize: '0.8rem',
                          color: '#17652f',
                          fontWeight: '700',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        Explore Towers ({bldsCount}) <ArrowRight size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TIER 2: SELECTED PROJECT BUILDINGS */}
      {selectedProject && !selectedBuilding && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Project Summary Banner */}
          <div className="g-card" style={{
            padding: '22px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px'
          }}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '14px'
            }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <h3 style={{ fontSize: '1.4rem', fontWeight: '600', color: '#0f172a' }}>{selectedProject.projectName}</h3>
                  <span style={{ fontSize: '0.75rem', background: '#e8f2e5', padding: '2px 8px', borderRadius: '4px', color: '#17652f', fontWeight: '700' }}>
                    {selectedProject.projectCode}
                  </span>
                  <StatusBadge status={selectedProject.status} />
                </div>
                <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <MapPin size={13} color="#17652f" style={{ flexShrink: 0 }} />
                  <span>{selectedProject.address?.addressLine1}, {selectedProject.address?.city}, {selectedProject.address?.state} - {selectedProject.address?.pincode}</span>
                </div>
              </div>

              {canCreate && (
                <button
                  onClick={() => setIsBuildingModalOpen(true)}
                  style={{
                    background: '#17652f',
                    color: '#ffffff',
                    padding: '8px 16px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: '600',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                    border: 'none'
                  }}
                >
                  <Plus size={15} /> Add Building / Tower
                </button>
              )}
            </div>

            {/* Project Aggregated Inventory Badges */}
            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '8px',
              padding: '14px 18px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <span style={{ fontSize: '0.74rem', fontWeight: '600', color: '#475569', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Project Inventory Availability Summary
                </span>
                <span style={{ fontSize: '0.76rem', fontWeight: '600', color: '#0f172a' }}>
                  {selectedProject.stats?.total || 0} Total Units • {selectedProject.stats?.occupancyRate || 0}% Occupied
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px' }}>
                <div style={{ background: '#e8f2e5', border: '1px solid #e8f2e5', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#17652f', textTransform: 'uppercase' }}>Vacancies</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: '600', color: '#17652f' }}>{selectedProject.stats?.available || 0}</div>
                  <div style={{ fontSize: '0.68rem', color: '#17652f' }}>{selectedProject.stats?.vacancyRate || 0}%</div>
                </div>

                <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#334155', textTransform: 'uppercase' }}>Reserved</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: '600', color: '#334155' }}>{selectedProject.stats?.reserved || 0}</div>
                  <div style={{ fontSize: '0.68rem', color: '#334155' }}>{selectedProject.stats?.reservedRate || 0}%</div>
                </div>

                <div style={{ background: '#e8f2e5', border: '1px solid #cde4c9', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#17652f', textTransform: 'uppercase' }}>Occupied</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: '600', color: '#17652f' }}>{selectedProject.stats?.occupied || 0}</div>
                  <div style={{ fontSize: '0.68rem', color: '#17652f' }}>{selectedProject.stats?.occupancyRate || 0}%</div>
                </div>

                <div style={{ background: '#f1f5f9', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                  <div style={{ fontSize: '0.66rem', fontWeight: '700', color: '#475569', textTransform: 'uppercase' }}>Total Units</div>
                  <div style={{ fontSize: '1.25rem', fontWeight: '600', color: '#0f172a' }}>{selectedProject.stats?.total || 0}</div>
                  <div style={{ fontSize: '0.68rem', color: '#64748b' }}>{(selectedProject.buildings || []).length} Towers</div>
                </div>
              </div>

              {renderSegmentedBar(
                selectedProject.stats?.available || 0,
                selectedProject.stats?.reserved || 0,
                selectedProject.stats?.occupied || 0,
                selectedProject.stats?.total || 0,
                8
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.15rem', fontWeight: '600', color: '#0f172a' }}>
              Buildings ({selectedProject.buildings?.length || 0})
            </h3>
          </div>

          {(!selectedProject.buildings || selectedProject.buildings.length === 0) ? (
            <div className="g-card" style={{ textAlign: 'center', padding: '40px 20px' }}>
              <Layers size={36} style={{ opacity: 0.3, margin: '0 auto 10px', color: '#727785' }} />
              <p style={{ color: '#414754', marginBottom: '14px' }}>No buildings added to this project yet.</p>
              <button
                onClick={() => setIsBuildingModalOpen(true)}
                style={{ background: '#17652f', color: '#ffffff', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', border: 'none', fontWeight: '600' }}
              >
                <Plus size={14} /> Add building
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '18px' }}>
              {selectedProject.buildings.map((bld) => (
                <div
                  key={bld._id || bld.id}
                  className="g-card"
                  onClick={() => setSelectedBuilding(bld)}
                  style={{
                    padding: '20px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '14px',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <h4 style={{ fontSize: '1.15rem', fontWeight: '600', color: '#0f172a' }}>{bld.buildingName}</h4>
                        <span style={{ fontSize: '0.7rem', background: '#e8f2e5', padding: '2px 6px', borderRadius: '4px', color: '#17652f', fontWeight: '700' }}>
                          {bld.buildingCode}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: '2px' }}>
                        Total Floors: <strong>{bld.numberOfFloors}</strong> • Total Units: <strong>{bld.stats?.total || 0}</strong>
                      </div>
                    </div>
                    <StatusBadge status={bld.status} />
                  </div>

                  {/* Tower Availability Breakdown: Vacancies, Reserved, Occupied */}
                  <div style={{
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '8px',
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.7rem', fontWeight: '600', color: '#64748b', textTransform: 'uppercase' }}>
                        Tower Occupancy Status
                      </span>
                      <span style={{ fontSize: '0.72rem', fontWeight: '600', color: '#1e293b' }}>
                        {bld.stats?.occupancyRate || 0}% Occupied
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }}>
                      {/* Vacancies */}
                      <div style={{ background: '#e8f2e5', border: '1px solid #e8f2e5', borderRadius: '6px', padding: '6px', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.62rem', fontWeight: '700', color: '#17652f', textTransform: 'uppercase' }}>Vacancies</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: '600', color: '#17652f' }}>{bld.stats?.available || 0}</div>
                      </div>

                      {/* Reserved */}
                      <div style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: '6px', padding: '6px', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.62rem', fontWeight: '700', color: '#334155', textTransform: 'uppercase' }}>Reserved</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: '600', color: '#334155' }}>{bld.stats?.reserved || 0}</div>
                      </div>

                      {/* Occupied */}
                      <div style={{ background: '#e8f2e5', border: '1px solid #cde4c9', borderRadius: '6px', padding: '6px', textAlign: 'center' }}>
                        <div style={{ fontSize: '0.62rem', fontWeight: '700', color: '#17652f', textTransform: 'uppercase' }}>Occupied</div>
                        <div style={{ fontSize: '1.15rem', fontWeight: '600', color: '#17652f' }}>{bld.stats?.occupied || 0}</div>
                      </div>
                    </div>

                    {renderSegmentedBar(
                      bld.stats?.available || 0,
                      bld.stats?.reserved || 0,
                      bld.stats?.occupied || 0,
                      bld.stats?.total || 0,
                      6
                    )}
                  </div>

                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    borderTop: '1px solid #dadce0',
                    paddingTop: '10px',
                    marginTop: '2px'
                  }}>
                    {canDelete && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteBuilding(bld);
                        }}
                        title="Delete Building"
                        style={{ background: '#f1f5f9', color: '#0f172a', padding: '5px 8px', borderRadius: '4px', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '4px', cursor: 'pointer', border: '1px solid #f1f5f9' }}
                      >
                        <Trash2 size={13} /> Delete
                      </button>
                    )}

                    <span style={{ fontSize: '0.8rem', color: '#17652f', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      View units <ArrowRight size={14} />
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TIER 3: SELECTED BUILDING FLATS */}
      {selectedBuilding && (
        <div>
          <div className="g-card" style={{
            padding: '20px 24px',
            marginBottom: '20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '14px'
          }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <h3 style={{ fontSize: '1.3rem', fontWeight: '600', color: '#0f172a' }}>{selectedBuilding.buildingName}</h3>
                <span style={{ fontSize: '0.72rem', background: '#e8f2e5', padding: '2px 8px', borderRadius: '4px', color: '#17652f', fontWeight: '600' }}>
                  {selectedBuilding.buildingCode}
                </span>
                <StatusBadge status={selectedBuilding.status} />
              </div>
              <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '3px' }}>
                Project: <strong>{selectedProject.projectName}</strong> • Floors: <strong>{selectedBuilding.numberOfFloors}</strong> • Total units: <strong>{flats.length}</strong>
              </div>

              {/* Tower Status Badges */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap', fontSize: '0.75rem' }}>
                <span style={{ background: '#e8f2e5', color: '#17652f', border: '1px solid #cde4c9', padding: '2px 8px', borderRadius: '6px', fontWeight: '600' }}>
                  Available: {availableCount} ({flats.length > 0 ? Math.round((availableCount / flats.length) * 100) : 0}%)
                </span>
                <span style={{ background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: '6px', fontWeight: '600' }}>
                  Reserved: {holdCount} ({flats.length > 0 ? Math.round((holdCount / flats.length) * 100) : 0}%)
                </span>
                <span style={{ background: '#e8f2e5', color: '#17652f', border: '1px solid #86c8a0', padding: '2px 8px', borderRadius: '6px', fontWeight: '600' }}>
                  Occupied: {soldCount} ({flats.length > 0 ? Math.round((soldCount / flats.length) * 100) : 0}%)
                </span>
              </div>
            </div>

            {canCreate && (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  onClick={() => setIsFloorModalOpen(true)}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #dadce0',
                    color: '#17652f',
                    padding: '8px 16px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: '600',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer'
                  }}
                >
                  <Plus size={15} /> Add Floor
                </button>

                <button
                  onClick={() => { setEditingFlat(null); setIsFlatModalOpen(true); }}
                  style={{
                    background: '#17652f',
                    color: '#ffffff',
                    padding: '8px 16px',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: '600',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    cursor: 'pointer',
                    border: 'none'
                  }}
                >
                  <Plus size={15} /> Add Flat Manually
                </button>
              </div>
            )}
          </div>

          {flats.length === 0 ? (
            <div className="g-card" style={{ textAlign: 'center', padding: '40px 20px' }}>
              <Home size={36} style={{ opacity: 0.3, margin: '0 auto 10px', color: '#727785' }} />
              <p style={{ color: '#414754', marginBottom: '14px' }}>No flats added to this building yet.</p>
              <button
                onClick={() => { setEditingFlat(null); setIsFlatModalOpen(true); }}
                style={{ background: '#17652f', color: '#ffffff', padding: '8px 16px', borderRadius: '6px', cursor: 'pointer', border: 'none', fontWeight: '600' }}
              >
                <Plus size={14} /> Add First Flat
              </button>
            </div>
          ) : (
            <div>
              {/* Flat Filter & Search Controls */}
              <div className="g-card" style={{
                padding: '16px 20px',
                marginBottom: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
                background: '#ffffff',
                border: '1px solid #dadce0',
                borderRadius: '12px'
              }}>
                {/* Availability Status Filter Tabs */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '10px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{
                      fontSize: '0.8rem',
                      fontWeight: '700',
                      color: '#414754',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                      marginRight: '4px'
                    }}>
                      <Filter size={15} color="#17652f" />
                      <span>Availability:</span>
                    </div>

                    {/* All Flats */}
                    <button
                      onClick={() => setAvailabilityFilter('all')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '20px',
                        fontSize: '0.8rem',
                        fontWeight: availabilityFilter === 'all' ? '700' : '500',
                        background: availabilityFilter === 'all' ? '#17652f' : '#f1f3f4',
                        color: availabilityFilter === 'all' ? '#ffffff' : '#3c4043',
                        border: availabilityFilter === 'all' ? '1px solid #17652f' : '1px solid #dadce0',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <span>All</span>
                      <span style={{
                        background: availabilityFilter === 'all' ? 'rgba(255,255,255,0.25)' : '#e8eaed',
                        color: availabilityFilter === 'all' ? '#ffffff' : '#5f6368',
                        padding: '1px 6px',
                        borderRadius: '10px',
                        fontSize: '0.72rem',
                        fontWeight: '700'
                      }}>
                        {flats.length}
                      </span>
                    </button>

                    {/* Available */}
                    <button
                      onClick={() => setAvailabilityFilter('available')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '20px',
                        fontSize: '0.8rem',
                        fontWeight: availabilityFilter === 'available' ? '700' : '600',
                        background: availabilityFilter === 'available' ? '#17652f' : '#e8f2e5',
                        color: availabilityFilter === 'available' ? '#ffffff' : '#17652f',
                        border: availabilityFilter === 'available' ? '1px solid #17652f' : '1px solid #cde4c9',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <CheckCircle2 size={13} />
                      <span>Available</span>
                      <span style={{
                        background: availabilityFilter === 'available' ? 'rgba(255,255,255,0.25)' : '#cde4c9',
                        color: availabilityFilter === 'available' ? '#ffffff' : '#17652f',
                        padding: '1px 6px',
                        borderRadius: '10px',
                        fontSize: '0.72rem',
                        fontWeight: '700'
                      }}>
                        {availableCount}
                      </span>
                    </button>

                    {/* Sold */}
                    <button
                      onClick={() => setAvailabilityFilter('sold')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '20px',
                        fontSize: '0.8rem',
                        fontWeight: availabilityFilter === 'sold' ? '700' : '600',
                        background: availabilityFilter === 'sold' ? '#5f6368' : '#f1f3f4',
                        color: availabilityFilter === 'sold' ? '#ffffff' : '#5f6368',
                        border: availabilityFilter === 'sold' ? '1px solid #5f6368' : '1px solid #dadce0',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <span>Sold</span>
                      <span style={{
                        background: availabilityFilter === 'sold' ? 'rgba(255,255,255,0.25)' : '#dadce0',
                        color: availabilityFilter === 'sold' ? '#ffffff' : '#414754',
                        padding: '1px 6px',
                        borderRadius: '10px',
                        fontSize: '0.72rem',
                        fontWeight: '700'
                      }}>
                        {soldCount}
                      </span>
                    </button>

                    {/* On Hold / Booked */}
                    <button
                      onClick={() => setAvailabilityFilter('hold')}
                      style={{
                        padding: '6px 12px',
                        borderRadius: '20px',
                        fontSize: '0.8rem',
                        fontWeight: availabilityFilter === 'hold' ? '700' : '600',
                        background: availabilityFilter === 'hold' ? '#475569' : '#f8fafc',
                        color: availabilityFilter === 'hold' ? '#ffffff' : '#475569',
                        border: availabilityFilter === 'hold' ? '1px solid #475569' : '1px solid #e2e8f0',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <Clock size={13} />
                      <span>On Hold / Booked</span>
                      <span style={{
                        background: availabilityFilter === 'hold' ? 'rgba(255,255,255,0.25)' : '#e2e8f0',
                        color: availabilityFilter === 'hold' ? '#ffffff' : '#0f172a',
                        padding: '1px 6px',
                        borderRadius: '10px',
                        fontSize: '0.72rem',
                        fontWeight: '700'
                      }}>
                        {holdCount}
                      </span>
                    </button>
                  </div>

                  {/* Summary & Selection Controls */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={handleSelectAllVisible}
                      style={{
                        background: '#f8fafc',
                        border: '1px solid #cbd5e1',
                        color: '#334155',
                        padding: '5px 10px',
                        borderRadius: '6px',
                        fontSize: '0.78rem',
                        fontWeight: '700',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        cursor: 'pointer'
                      }}
                    >
                      {filteredFlats.length > 0 && filteredFlats.every((f) => selectedFlatIds.includes(f._id || f.id)) ? (
                        <>
                          <CheckSquare size={14} color="#17652f" /> Deselect All ({filteredFlats.length})
                        </>
                      ) : (
                        <>
                          <Square size={14} color="#64748b" /> Select All ({filteredFlats.length})
                        </>
                      )}
                    </button>

                    <span style={{ fontSize: '0.82rem', color: '#5f6368', fontWeight: '500' }}>
                      Showing <strong>{filteredFlats.length}</strong> of <strong>{flats.length}</strong> flats
                    </span>
                    {hasActiveFilters && (
                      <button
                        onClick={resetFlatFilters}
                        style={{
                          background: '#f1f5f9',
                          border: '1px solid #cbd5e1',
                          color: '#0f172a',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: '600',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          cursor: 'pointer'
                        }}
                      >
                        <RotateCcw size={12} /> Clear Filters
                      </button>
                    )}
                  </div>
                </div>

                {/* Secondary Search & Floor / BHK Dropdown Row */}
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                  flexWrap: 'wrap',
                  borderTop: '1px solid #f1f3f4',
                  paddingTop: '12px'
                }}>
                  {/* Search Flat Number */}
                  <div style={{
                    position: 'relative',
                    flex: '1 1 200px',
                    minWidth: '180px'
                  }}>
                    <Search size={14} color="#727785" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      placeholder="Search flat number (e.g. 1003, A237)..."
                      value={flatSearchQuery}
                      onChange={(e) => setFlatSearchQuery(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '7px 30px 7px 32px',
                        borderRadius: '6px',
                        border: '1px solid #dadce0',
                        fontSize: '0.82rem',
                        boxSizing: 'border-box',
                        outline: 'none'
                      }}
                    />
                    {flatSearchQuery && (
                      <button
                        onClick={() => setFlatSearchQuery('')}
                        style={{
                          position: 'absolute',
                          right: '8px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          background: 'none',
                          border: 'none',
                          cursor: 'pointer',
                          padding: '2px',
                          color: '#727785'
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>

                  {/* Floor Dropdown */}
                  {uniqueFloors.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontSize: '0.78rem', color: '#5f6368', fontWeight: '500' }}>Floor:</span>
                      <select
                        value={floorFilter}
                        onChange={(e) => setFloorFilter(e.target.value)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: '1px solid #dadce0',
                          fontSize: '0.82rem',
                          background: '#ffffff',
                          color: '#3c4043',
                          cursor: 'pointer'
                        }}
                      >
                        <option value="all">All Floors ({uniqueFloors.length})</option>
                        {uniqueFloors.map((floor) => (
                          <option key={floor} value={floor}>{Number(floor) === 0 ? 'Ground Floor' : `Floor ${floor}`}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* BHK Configuration Dropdown */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <span style={{ fontSize: '0.78rem', color: '#5f6368', fontWeight: '500' }}>Flat Type:</span>
                    <select
                      value={bhkFilter}
                      onChange={(e) => setBhkFilter(e.target.value)}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid #dadce0',
                        fontSize: '0.82rem',
                        background: '#ffffff',
                        color: '#3c4043',
                        cursor: 'pointer'
                      }}
                    >
                      <option value="all">All Flat Types</option>
                      {uniqueBhkTypes.map((bhk) => (
                        <option key={bhk} value={bhk}>{bhk}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Flats Listing / Skeletons / Empty State */}
              {loadingFlats ? (
                <TableSkeleton rows={7} columns={6} />
              ) : flats.length === 0 ? (
                <EmptyState
                  icon={Home}
                  title={`No Flats in ${selectedBuilding.buildingName} Yet`}
                  description="Add floors and flats manually to populate your building inventory matrix."
                  primaryAction={() => setIsFloorModalOpen(true)}
                  primaryActionLabel="Add Floor & Flats Manually"
                  primaryActionIcon={Plus}
                />
              ) : filteredFlats.length === 0 ? (
                <EmptyState
                  icon={Filter}
                  title="No Flats Match Your Filters"
                  description={`There are no units matching the selected availability status or search terms in ${selectedBuilding.buildingName}.`}
                  primaryAction={resetFlatFilters}
                  primaryActionLabel={`Show All Flats (${flats.length})`}
                  primaryActionIcon={RotateCcw}
                />
              ) : (
                <div className="animate-fade-in" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '14px' }}>
                  {filteredFlats.map((flat) => {
                    const fId = flat._id || flat.id;
                    const isSelected = selectedFlatIdSet.has(fId);

                    return (
                    <div
                      key={fId}
                      className="g-card"
                    onClick={() => {
                      setSelectedFlatForDetail(flat);
                      setIsFlatDetailOpen(true);
                    }}
                    style={{
                      padding: '16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                      cursor: 'pointer',
                      transition: 'all 0.2s ease',
                      border: isSelected ? '2px solid #17652f' : '1px solid #dadce0',
                      background: isSelected ? '#f4f8fe' : '#ffffff',
                      position: 'relative'
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 6px 18px rgba(23, 101, 47, 0.12)';
                      if (!isSelected) e.currentTarget.style.borderColor = '#17652f';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'translateY(0)';
                      e.currentTarget.style.boxShadow = 'none';
                      if (!isSelected) e.currentTarget.style.borderColor = '#dadce0';
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => handleToggleSelectFlat(fId, e)}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            width: '18px',
                            height: '18px',
                            cursor: 'pointer',
                            accentColor: '#17652f'
                          }}
                          title="Select unit for bulk rental & sales enrollment"
                        />
                        <div style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '6px',
                          background: isSelected ? '#d8e2ff' : '#e8f2e5',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#17652f',
                          fontWeight: '600'
                        }}>
                          <Home size={15} />
                        </div>
                        <div>
                          <span style={{ fontSize: '1.05rem', fontWeight: '700', color: '#191c1d' }}>{flat.flatNumber}</span>
                          <span style={{ fontSize: '0.68rem', color: '#17652f', display: 'block', fontWeight: '600' }}>
                            Click to inspect </span>
                        </div>
                      </div>
                      <StatusBadge status={flat.status} />
                    </div>

                    <div style={{
                      background: '#f8f9fa',
                      border: '1px solid #dadce0',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      fontSize: '0.75rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px',
                      color: '#414754'
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Floor:</span>
                        <strong style={{ color: '#191c1d' }}>{(() => { const fl = resolveFlatFloor(flat); return fl === 0 ? 'Ground Floor' : `Floor ${fl}`; })()}</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Configuration:</span>
                        <strong style={{ color: '#191c1d' }}>{flat.bhkType || '2BHK'} ({flat.carpetArea || 950} sq.ft)</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span>Rental Program:</span>
                        <strong style={{ color: flat.takenForRental ? '#17652f' : '#727785' }}>
                          {flat.takenForRental ? '3-Yr Rental Lock-in' : 'Available'}
                        </strong>
                      </div>
                    </div>

                    <div style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderTop: '1px solid #dadce0',
                      paddingTop: '8px'
                    }}>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/inventory/flats/${fId}`);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: 0,
                          fontSize: '0.75rem',
                          color: '#17652f',
                          fontWeight: '700',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                        title="Open comprehensive Flat Profile Page"
                      >
                        Flat Profile &amp; Passbook </button>

                      <div style={{ display: 'flex', gap: '6px' }}>
                        {canEdit && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingFlat(flat);
                              setIsFlatModalOpen(true);
                            }}
                            title="Edit Flat"
                            style={{ padding: '5px 8px', background: '#f3f4f5', borderRadius: '4px', color: '#414754', cursor: 'pointer', border: '1px solid #dadce0' }}
                          >
                            <Edit size={13} />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteFlat(flat);
                            }}
                            title="Delete Flat"
                            style={{ padding: '5px 8px', background: '#f1f5f9', borderRadius: '4px', color: '#0f172a', cursor: 'pointer', border: '1px solid #f1f5f9' }}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODAL DIALOGS FOR INVENTORY MANUAL ENTRY */}
      <ManualProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => setIsProjectModalOpen(false)}
        onSubmit={handleSaveProject}
        project={editingProject}
      />

      <ManualBuildingModal
        isOpen={isBuildingModalOpen}
        onClose={() => setIsBuildingModalOpen(false)}
        onSubmit={handleAddBuilding}
        projectName={selectedProject?.projectName}
      />

      <ManualFloorModal
        isOpen={isFloorModalOpen}
        onClose={() => setIsFloorModalOpen(false)}
        onSubmit={handleAddFloor}
        projectName={selectedProject?.projectName}
        building={selectedBuilding}
      />

      <ManualFlatModal
        isOpen={isFlatModalOpen}
        onClose={() => setIsFlatModalOpen(false)}
        onSubmit={handleSaveFlat}
        projectId={selectedProject?._id || selectedProject?.id}
        buildingId={selectedBuilding?._id || selectedBuilding?.id}
        buildingName={selectedBuilding?.buildingName}
        flat={editingFlat}
      />

      {/* FLOATING BULK SELECTION ACTION BAR */}
      {selectedFlatIds.length > 0 && (
        <div style={{
          position: 'sticky',
          bottom: 'calc(env(safe-area-inset-bottom, 0px) + 76px)',
          zIndex: 40,
          background: '#17652f',
          color: '#ffffff',
          padding: '12px 24px',
          borderRadius: '10px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: '0 8px 30px rgba(0,0,0,0.3)',
          flexWrap: 'wrap',
          gap: '12px',
          animation: 'fadeIn 0.2s ease-in-out'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <span style={{ fontSize: '0.92rem', fontWeight: '600', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckCircle2 size={18} color="#17652f" />
              {selectedFlatIds.length} Unit(s) Selected
            </span>
            <button
              onClick={handleClearSelection}
              style={{
                background: '#e8f2e5',
                color: '#e2e8f0',
                border: 'none',
                borderRadius: '6px',
                padding: '5px 12px',
                fontSize: '0.78rem',
                cursor: 'pointer',
                fontWeight: '600'
              }}
            >
              Clear Selection
            </button>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
            {canDelete && (
              <button
                onClick={handleBulkDeleteSelected}
                style={{
                  background: '#17652f',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  padding: '9px 16px',
                  fontSize: '0.84rem',
                  fontWeight: '700',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  boxShadow: '0 2px 8px rgba(220,38,38,0.4)'
                }}
              >
                <Trash2 size={15} /> Delete Selected ({selectedFlatIds.length})
              </button>
            )}
          </div>
        </div>
      )}

      {/* FLAT DETAIL & ARCHITECTURAL SPECIFICATIONS MODAL */}
      <FlatDetailModal
        isOpen={isFlatDetailOpen}
        onClose={() => {
          setIsFlatDetailOpen(false);
          setSelectedFlatForDetail(null);
        }}
        flatId={selectedFlatForDetail?._id || selectedFlatForDetail?.id}
        initialFlat={selectedFlatForDetail}
        projectName={selectedProject?.projectName}
        buildingName={selectedBuilding?.buildingName}
        onEditFlat={(flatToEdit) => {
          setEditingFlat(flatToEdit);
          setIsFlatModalOpen(true);
        }}
      />

      {/* IMPORT FLATS EXCEL MODAL */}
      <ImportFlatsModal
        isOpen={isImportFlatsModalOpen}
        onClose={() => setIsImportFlatsModalOpen(false)}
        onSuccess={() => {
          fetchFlats();
          fetchProjects();
        }}
        projectId={selectedProject?._id || selectedProject?.id}
        buildingId={selectedBuilding?._id || selectedBuilding?.id}
        buildingName={selectedBuilding?.buildingName || 'Selected Building'}
      />

    </div>
  );
};
